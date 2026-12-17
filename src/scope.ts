import { existsSync, lstatSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import fg from 'fast-glob';
import type { ScopeEvidence } from './model.js';
import { decodePolicy } from './policy.js';

const normalized = (path: string): string => path.replaceAll('\\', '/');
const supported = (path: string): boolean => path.endsWith('.ts') || path.endsWith('.tsx');
const unsupported = (path: string): boolean =>
  ['.cts', '.mts', '.js', '.jsx', '.cjs', '.mjs'].some((extension) => path.endsWith(extension));
const sort = (paths: readonly string[]): readonly string[] =>
  [...paths].sort((left, right) => left.localeCompare(right));

interface Matches {
  readonly regular: readonly string[];
  readonly symlinks: readonly string[];
  readonly unsupported: readonly string[];
}

const emptyMatches = (): Matches => ({ regular: [], symlinks: [], unsupported: [] });

const linkedPath = (root: string, base: string): string | null => {
  if (base === '') return null;
  let current = root;
  for (const component of base.split('/')) {
    if (component === '' || component === '.') continue;
    current = resolve(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) return normalized(relative(root, current));
    } catch {
      return null;
    }
  }
  return null;
};

const glob = (root: string, pattern: string): Matches => {
  const regular: string[] = [];
  const symlinks: string[] = [];
  const unsupportedPaths: string[] = [];
  const groupedTasks = fg.generateTasks(pattern, {
    onlyFiles: false,
    unique: true,
    followSymbolicLinks: false
  });
  const positives = [...new Set(groupedTasks.flatMap((task) => task.positive))];
  for (const positive of positives) {
    const tasks = fg.generateTasks(positive, {
      onlyFiles: false,
      unique: true,
      followSymbolicLinks: false
    });
    for (const task of tasks) {
      const linkedBase = linkedPath(root, task.base);
      if (linkedBase !== null) {
        symlinks.push(linkedBase);
        continue;
      }
      for (const absolute of fg.sync(task.patterns, {
        cwd: root,
        absolute: true,
        onlyFiles: false,
        unique: true,
        followSymbolicLinks: false
      })) {
        const path = normalized(relative(root, absolute));
        const linked = linkedPath(root, path);
        if (linked !== null) {
          symlinks.push(linked);
          continue;
        }
        const stat = lstatSync(absolute);
        if (stat.isFile()) {
          if (supported(path)) regular.push(path);
          else if (unsupported(path)) unsupportedPaths.push(path);
        }
      }
    }
  }
  return {
    regular: sort(regular),
    symlinks: sort(symlinks),
    unsupported: sort(unsupportedPaths)
  };
};

export interface ResolvedScope {
  readonly evidence: ScopeEvidence;
  readonly generatedPaths: readonly string[];
  readonly symlinkPaths: readonly string[];
  readonly unsupportedPaths: readonly string[];
  readonly domainAbsolutePaths: ReadonlySet<string>;
  readonly boundaryAbsolutePaths: ReadonlySet<string>;
}

export const resolveScope = (root: string, policyInput: unknown): ResolvedScope => {
  const policy = decodePolicy(policyInput);
  if (!existsSync(root)) throw new Error('Target does not exist.');
  const domainMatches = policy.domainGlobs.map((pattern) => glob(root, pattern));
  const boundaryMatches = policy.boundaryGlobs.map((pattern) => glob(root, pattern));
  const excludedMatches = policy.excludedGlobs.map((pattern) => glob(root, pattern));
  const generatedMatches = policy.generatedGlobs.map((pattern) => glob(root, pattern));
  const flatten = (matches: readonly Matches[], kind: keyof Matches): readonly string[] =>
    sort([...new Set(matches.flatMap((match) => match[kind]))]);
  const domain = flatten(domainMatches, 'regular');
  const boundary = flatten(boundaryMatches, 'regular');
  const excludedPaths = flatten(excludedMatches, 'regular');
  const generatedPaths = flatten(generatedMatches, 'regular');
  const symlinkPaths = flatten(
    [...domainMatches, ...boundaryMatches, ...excludedMatches, ...generatedMatches],
    'symlinks'
  );
  const unsupportedPaths = flatten([...domainMatches, ...boundaryMatches], 'unsupported');
  const exclusions = new Set([...excludedPaths, ...generatedPaths, ...symlinkPaths]);
  const domainPaths = domain.filter((path) => !exclusions.has(path));
  const boundaryPaths = boundary.filter((path) => !exclusions.has(path));
  const scannedPaths = sort([...new Set([...domainPaths, ...boundaryPaths])]);
  const matched = (match: Matches): boolean =>
    match.regular.length + match.symlinks.length + match.unsupported.length > 0;
  const matchedSource = (match: Matches): boolean =>
    match.regular.length + match.symlinks.length > 0;
  const unmatchedGlobs = sort([
    ...policy.domainGlobs.filter((_, index) => !matched(domainMatches[index] ?? emptyMatches())),
    ...policy.boundaryGlobs.filter(
      (_, index) => !matched(boundaryMatches[index] ?? emptyMatches())
    ),
    ...policy.excludedGlobs.filter(
      (_, index) => !matchedSource(excludedMatches[index] ?? emptyMatches())
    ),
    ...policy.generatedGlobs.filter(
      (_, index) => !matchedSource(generatedMatches[index] ?? emptyMatches())
    )
  ]);
  const requiredUnmatched = [...domainMatches, ...boundaryMatches].some((match) => !matched(match));
  const evidence: ScopeEvidence = {
    scannedPaths,
    domainPaths,
    boundaryPaths,
    excludedPaths,
    unloadedPaths: [],
    unmatchedGlobs,
    complete: scannedPaths.length > 0 && !requiredUnmatched
  };
  return {
    evidence,
    generatedPaths,
    symlinkPaths,
    unsupportedPaths,
    domainAbsolutePaths: new Set(domainPaths.map((path) => resolve(root, path))),
    boundaryAbsolutePaths: new Set(boundaryPaths.map((path) => resolve(root, path)))
  };
};
