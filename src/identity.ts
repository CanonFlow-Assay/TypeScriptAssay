import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, posix, relative, resolve, win32 } from 'node:path';
import { canonicalJson, sha256 } from './canonical.js';
import { parseJson } from './json.js';
import type {
  IdentityEvidence,
  LockFileEvidence,
  SourceFileEvidence,
  WorkspaceEvidence
} from './model.js';
import type { ResolvedScope } from './scope.js';

export const normalizePortablePath = (path: string): string => {
  if (path.includes('\0') || isAbsolute(path) || win32.isAbsolute(path)) {
    throw new Error('Expected a relative path.');
  }
  const normalized = posix.normalize(path.replaceAll('\\', '/'));
  return normalized === '' ? '.' : normalized;
};

export const portablePath = (root: string, path: string): string =>
  normalizePortablePath(relative(resolve(root), resolve(path)));

export const redactRoot = (
  root: string,
  message: string,
  knownPaths: readonly string[] = []
): string => {
  const absolute = resolve(root);
  let normalized = message;
  for (const path of [...new Set(knownPaths)].sort((left, right) => right.length - left.length)) {
    const resolved = resolve(path);
    normalized = normalized
      .replaceAll(resolved, portablePath(root, resolved))
      .replaceAll(resolved.replaceAll('/', '\\'), portablePath(root, resolved));
  }
  normalized = normalized.replace(
    /(["'])((?:\/|[A-Za-z]:\\)[\s\S]*?)\1(?=\s*(?:not\b|or\b|and\b|is\b|was\b|in\b|from\b|[.,;:)\]]|$))/g,
    (_match, quote: string, path: string) => {
      if (!path.startsWith('/')) return quote + '<external-path>' + quote;
      return quote + portablePath(root, path) + quote;
    }
  );
  return normalized
    .replaceAll(absolute, '<project>')
    .replaceAll(absolute.replaceAll('/', '\\'), '<project>');
};

export const sourceContentDigest = (sources: readonly SourceFileEvidence[]): string =>
  sha256(
    canonicalJson(
      sources
        .filter((source) => source.disposition === 'analyzed' || source.disposition === 'unloaded')
        .map((source) => ({ path: source.path, digest: source.digest }))
    )
  );

export const sourceSetDigest = (sources: readonly SourceFileEvidence[]): string =>
  sha256(canonicalJson(sources));

export const captureSources = (
  root: string,
  scope: ResolvedScope,
  unloadedPaths: readonly string[] = []
): readonly SourceFileEvidence[] => {
  const unloaded = new Set(unloadedPaths);
  const paths = new Set([
    ...scope.evidence.scannedPaths,
    ...scope.evidence.excludedPaths,
    ...scope.generatedPaths,
    ...scope.symlinkPaths,
    ...scope.unsupportedPaths
  ]);
  return [...paths]
    .sort((left, right) => left.localeCompare(right))
    .map((path) => {
      const absolute = resolve(root, path);
      const stat = lstatSync(absolute);
      const disposition = scope.symlinkPaths.includes(path)
        ? 'symlink'
        : scope.unsupportedPaths.includes(path)
          ? 'unsupported'
          : scope.evidence.excludedPaths.includes(path)
            ? 'excluded'
            : scope.generatedPaths.includes(path)
              ? 'generated'
              : unloaded.has(path)
                ? 'unloaded'
                : 'analyzed';
      if (stat.isSymbolicLink() || disposition === 'symlink') {
        return { path, digest: null, byteLength: null, disposition: 'symlink' };
      }
      const bytes = readFileSync(absolute);
      return { path, digest: sha256(bytes), byteLength: bytes.byteLength, disposition };
    });
};

// Keep npm's precedence and the historical order of lock records in receipts.
export const lockFiles: readonly {
  readonly kind: LockFileEvidence['kind'];
  readonly name: string;
}[] = [
  { kind: 'npm-shrinkwrap', name: 'npm-shrinkwrap.json' },
  { kind: 'package-lock', name: 'package-lock.json' },
  { kind: 'pnpm-lock', name: 'pnpm-lock.yaml' }
];

const competingLocks = (locks: readonly LockFileEvidence[]): boolean =>
  locks.length > 1 && locks.some((lock) => lock.kind === 'pnpm-lock');

export const lockBinding = (locks: readonly LockFileEvidence[]) => {
  if (competingLocks(locks)) return { primaryLock: null, packageLockDigest: null };
  return {
    primaryLock: locks[0]?.path ?? null,
    // Existing npm receipts bind package-lock bytes even when shrinkwrap takes precedence.
    packageLockDigest:
      locks.find((lock) => lock.kind === 'package-lock')?.digest ?? locks[0]?.digest ?? null
  };
};

const applicableLocks = (root: string): readonly Pick<LockFileEvidence, 'path' | 'kind'>[] => {
  let directory = resolve(root);
  for (;;) {
    const existing = lockFiles
      .map(({ kind, name }) => ({ kind, path: resolve(directory, name) }))
      .filter(({ path }) => existsSync(path));
    if (existing.length > 0) return existing;
    const parent = dirname(directory);
    if (parent === directory) return [];
    directory = parent;
  }
};

export const captureLocks = (root: string) => {
  const locks = applicableLocks(root).map(({ path, kind }): LockFileEvidence => {
    const raw = readFileSync(path);
    // pnpm identity covers the exact bytes. It makes no claim about YAML semantics.
    if (kind !== 'pnpm-lock') parseJson(raw, kind);
    return { path: portablePath(root, path), kind, digest: sha256(raw) };
  });
  return { locks, ...lockBinding(locks) };
};

export const workspaceEvidence = (root: string): WorkspaceEvidence => {
  let directory = resolve(root);
  let nearestManifest: WorkspaceEvidence | null = null;
  for (;;) {
    const pnpm = resolve(directory, 'pnpm-workspace.yaml');
    if (existsSync(pnpm)) {
      return {
        kind: 'pnpm',
        path: portablePath(root, pnpm),
        digest: sha256(readFileSync(pnpm)),
        supported: false
      };
    }
    const manifest = resolve(directory, 'package.json');
    if (existsSync(manifest)) {
      const raw = readFileSync(manifest);
      try {
        const value: unknown = parseJson(raw, 'package manifest');
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          const workspaces = Object.hasOwn(value, 'workspaces');
          const packageManager = 'packageManager' in value ? String(value.packageManager) : '';
          if (workspaces) {
            return {
              kind: packageManager.startsWith('yarn') ? 'yarn' : 'npm',
              path: portablePath(root, manifest),
              digest: sha256(raw),
              supported: false
            };
          }
        }
        if (nearestManifest === null) {
          nearestManifest = {
            kind: 'single-project',
            path: portablePath(root, manifest),
            digest: sha256(raw),
            supported: true
          };
        }
      } catch {
        return {
          kind: 'npm',
          path: portablePath(root, manifest),
          digest: null,
          supported: false
        };
      }
    }
    const parent = dirname(directory);
    if (parent === directory) {
      return (
        nearestManifest ?? { kind: 'single-project', path: null, digest: null, supported: true }
      );
    }
    directory = parent;
  }
};

const pathOptionNames = new Set([
  'baseUrl',
  'declarationDir',
  'mapRoot',
  'outDir',
  'outFile',
  'rootDir',
  'sourceRoot',
  'tsBuildInfoFile'
]);

const optionValue = (root: string, key: string, value: unknown): unknown => {
  if (typeof value === 'string') {
    if (isAbsolute(value)) return portablePath(root, value);
    return pathOptionNames.has(key) || key === 'paths' ? value.replaceAll('\\', '/') : value;
  }
  if (Array.isArray(value)) return value.map((item) => optionValue(root, key, item));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([member, item]) => [member, optionValue(root, member, item)])
    );
  }
  return value;
};

export const portableCompilerOptions = (
  root: string,
  options: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries(options)
      .filter(([key]) => key !== 'configFilePath')
      .map(([key, value]) => [key, optionValue(root, key, value)])
  );

const decodeWorkspace = (value: unknown): WorkspaceEvidence => {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('kind' in value) ||
    !('path' in value) ||
    !('digest' in value) ||
    !('supported' in value)
  ) {
    throw new Error('Invalid workspace evidence.');
  }
  const { kind, path, digest, supported } = value;
  if (kind !== 'single-project' && kind !== 'npm' && kind !== 'yarn' && kind !== 'pnpm') {
    throw new Error('Invalid workspace kind.');
  }
  if (path !== null && typeof path !== 'string') throw new Error('Invalid workspace path.');
  if (digest !== null && (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))) {
    throw new Error('Invalid workspace digest.');
  }
  if (typeof supported !== 'boolean') throw new Error('Invalid workspace support flag.');
  return { kind, path, digest, supported };
};

export const identityGaps = (
  scope: ResolvedScope,
  unloadedPaths: readonly string[],
  projectComplete: boolean,
  referencesComplete: boolean,
  workspaceInput: unknown,
  locks: readonly LockFileEvidence[]
): readonly string[] => {
  const workspace = decodeWorkspace(workspaceInput);
  return [
    ...(competingLocks(locks)
      ? ['Competing dependency locks prevent a unique npm or pnpm selection.']
      : []),
    ...(scope.symlinkPaths.length > 0
      ? [`Symbolic-link source files were not followed: ${scope.symlinkPaths.join(', ')}`]
      : []),
    ...(scope.unsupportedPaths.length > 0
      ? [`Unsupported source files matched the policy: ${scope.unsupportedPaths.join(', ')}`]
      : []),
    ...(unloadedPaths.length > 0
      ? [`Selected source files were not loaded by the project: ${unloadedPaths.join(', ')}`]
      : []),
    ...(!projectComplete ? ['Project configuration identity is incomplete.'] : []),
    ...(!referencesComplete ? ['One or more project references could not be resolved.'] : []),
    ...(!workspace.supported
      ? [
          `${workspace.kind} workspace expansion is unsupported; only the selected project was analyzed.`
        ]
      : [])
  ];
};

export const emptyIdentity = (): IdentityEvidence | null => null;
