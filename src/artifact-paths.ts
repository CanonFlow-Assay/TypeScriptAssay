import { existsSync, lstatSync, readlinkSync, realpathSync, statSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import fg from 'fast-glob';
import ts from 'typescript';
import type { LoadedPolicy } from './policy.js';
import { resolveScope } from './scope.js';
import { lockFiles, workspaceEvidence } from './identity.js';
interface Identity {
  readonly path: string;
  readonly inode: string | null;
}
const sourceRoot = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
// realpath cannot resolve a dangling link. Follow each link before consuming
// ".." and retain missing components that mkdir could make visible.
const identity = (file: string, missing?: Set<string>): Identity => {
  if (existsSync(file)) {
    const stat = statSync(file);
    return { path: realpathSync.native(file), inode: String(stat.dev) + ':' + String(stat.ino) };
  }
  let links = 0;
  const walk = (input: string, base: string): string => {
    const root = parse(input).root;
    let current = isAbsolute(input) ? root : base;
    for (const part of input.slice(root.length).split(sep)) {
      if (!part || part === '.') continue;
      if (part === '..') {
        current = dirname(current);
        continue;
      }
      const next = join(current, part);
      const stat = lstatSync(next, { throwIfNoEntry: false });
      if (!stat) missing?.add(next);
      if (stat?.isSymbolicLink()) {
        if (++links > 40) throw new Error('Symbolic-link loop or too many links in artifact path');
        current = walk(readlinkSync(next), current);
      } else current = next;
    }
    return current;
  };
  return { path: walk(file, process.cwd()), inode: null };
};
const aliases = (a: Identity, b: Identity): boolean =>
  a.path === b.path || (a.inode !== null && a.inode === b.inode);
export const validateArtifactPaths = (
  target: string,
  outputs: readonly string[],
  loaded?: LoadedPolicy
): void => {
  let root = loaded?.root ?? resolve(target);
  while (!existsSync(root)) root = dirname(root);
  if (statSync(root).isFile()) root = dirname(root);
  const protectedFiles = fg.sync(
    [
      '**/*.ts',
      '**/*.tsx',
      '**/tsconfig*.json',
      '**/package.json',
      ...lockFiles.map(({ name }) => '**/' + name),
      '**/.tsassay.json'
    ],
    {
      cwd: root,
      absolute: true,
      onlyFiles: true,
      followSymbolicLinks: false,
      ignore: ['node_modules/**', 'dist/**', 'artifacts/**', '.git/**']
    }
  );
  if (loaded) {
    const scope = resolveScope(loaded.root, loaded.policy);
    const observedSources = new Set([
      ...scope.evidence.scannedPaths,
      ...scope.evidence.excludedPaths,
      ...scope.generatedPaths,
      ...scope.symlinkPaths,
      ...scope.unsupportedPaths
    ]);
    protectedFiles.push(
      loaded.path,
      ...[...observedSources].map((file) => resolve(loaded.root, file))
    );
    const workspacePath = workspaceEvidence(loaded.root).path;
    if (workspacePath !== null) protectedFiles.push(resolve(loaded.root, workspacePath));
    for (const command of loaded.policy.requiredCommands)
      for (const token of typeof command !== 'string'
        ? [command.executable, ...command.args]
        : (command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [])) {
        const file = resolve(
          loaded.root,
          typeof command !== 'string' ? token : token.replace(/^['"]|['"]$/g, '')
        );
        if (existsSync(file) && statSync(file).isFile()) protectedFiles.push(file);
      }
  }
  const config = ts.findConfigFile(root, (file) => ts.sys.fileExists(file), 'tsconfig.json');
  if (config) {
    protectedFiles.push(config);
    try {
      const source = ts.readJsonConfigFile(config, (file) => ts.sys.readFile(file));
      const parsed = ts.parseJsonSourceFileConfigFileContent(
        source,
        ts.sys,
        dirname(config),
        undefined,
        config
      );
      protectedFiles.push(
        ...(source.extendedSourceFiles ?? []),
        ...(parsed.projectReferences ?? []).map((reference) =>
          ts.resolveProjectReferencePath(reference)
        )
      );
    } catch {
      /* Invalid project evidence is handled by the existing evaluator. */
    }
  }
  protectedFiles.push(
    ...readdirSync(sourceRoot)
      .filter((file) => /\.[jt]s$/.test(file))
      .map((file) => resolve(sourceRoot, file)),
    require.resolve('typescript')
  );
  const protectedIdentities = protectedFiles.map((file) => identity(file));
  const missingLocks = new Set<string>();
  // Even an absent lock can change the selection if a report creates it.
  for (let directory = root; ; directory = dirname(directory)) {
    for (const { name } of lockFiles)
      protectedIdentities.push(identity(resolve(directory, name), missingLocks));
    if (directory === dirname(directory)) break;
  }
  const chosen: Identity[] = [];
  for (const output of outputs) {
    const current = identity(output);
    const createdParents = new Set<string>();
    identity(dirname(resolve(output)), createdParents);
    if (Array.from(createdParents).some((path) => missingLocks.has(path)))
      throw new Error('Artifact directory would change dependency lock visibility');
    if (
      missingLocks.has(current.path) ||
      protectedIdentities.some((input) => aliases(input, current))
    )
      throw new Error('Artifact destination aliases an observed input or evaluator');
    if (chosen.some((previous) => aliases(previous, current)))
      throw new Error('Artifact destinations alias each other');
    chosen.push(current);
  }
};
