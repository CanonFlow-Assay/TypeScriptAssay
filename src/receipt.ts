import { commandName } from './commands.js';
import { replayCommands } from './command-evidence.js';
import ts from 'typescript';
import { canonicalJson, sha256 } from './canonical.js';
import { findRule, ruleCatalogDigest } from './catalog.js';
import { parseJson } from './json.js';
import { decodePolicy } from './policy.js';
import {
  identityGaps,
  lockBinding,
  lockFiles,
  normalizePortablePath,
  sourceContentDigest,
  sourceSetDigest
} from './identity.js';
import type {
  CommandEvidence,
  DecisionInputs,
  Finding,
  IdentityEvidence,
  LegacyReceipt,
  ProjectConfigEvidence,
  Receipt,
  RecordedReceipt,
  ScopeEvidence,
  Verdict,
  Version2Receipt
} from './model.js';
import { toSarif } from './sarif.js';
import { analysisCancelledReason, consistentCommand, decide } from './verdict.js';
import { producerVersion } from './version.js';

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error('Invalid receipt: ' + message);
}

const parse = (input: string | Uint8Array): unknown => parseJson(input, 'receipt');

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const exact = (value: unknown, label: string, keys: readonly string[]): Fields => {
  check(isObject(value), label + ' must be an object');
  check(
    keys.length === Object.keys(value).length && keys.every((key) => Object.hasOwn(value, key)),
    label + ' has missing or unexpected fields'
  );
  return value;
};
const text = (value: unknown): string => {
  check(typeof value === 'string' && value.trim().length > 0, 'expected nonempty text');
  return value;
};
const bool = (value: unknown): boolean => {
  check(typeof value === 'boolean', 'expected boolean');
  return value;
};
const number = (value: unknown, minimum = 1): number => {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum,
    'expected integer'
  );
  return value;
};
const oneOf = <T extends string>(value: unknown, ...options: readonly T[]): T => {
  const found = options.find((option) => option === value);
  check(found !== undefined, 'expected ' + options.join(' or '));
  return found;
};
const digest = (value: unknown): string => {
  const result = text(value);
  check(/^[a-f0-9]{64}$/.test(result), 'SHA-256');
  return result;
};
const optionalDigest = (value: unknown): string | null => (value === null ? null : digest(value));
const list = <T>(value: unknown, decode: (item: unknown) => T): readonly T[] => {
  check(Array.isArray(value), 'expected array');
  return value.map(decode);
};
const unique = (items: readonly string[], label: string): readonly string[] => {
  check(new Set(items).size === items.length, 'duplicate ' + label);
  return items;
};
const same = (a: unknown, b: unknown, label: string): void =>
  check(canonicalJson(a) === canonicalJson(b), label);

const readScope = (value: unknown): ScopeEvidence => {
  const s = exact(value, 'scope', [
    'complete',
    'domainPaths',
    'boundaryPaths',
    'scannedPaths',
    'unloadedPaths',
    'excludedPaths',
    'unmatchedGlobs'
  ]);
  const domainPaths = unique(list(s.domainPaths, text), 'domain path');
  const boundaryPaths = unique(list(s.boundaryPaths, text), 'boundary path');
  const scannedPaths = unique(list(s.scannedPaths, text), 'scanned path');
  const excludedPaths = unique(list(s.excludedPaths, text), 'excluded path');
  const unloadedPaths = unique(list(s.unloadedPaths, text), 'unloaded path');
  const unmatchedGlobs = list(s.unmatchedGlobs, text);
  const complete = bool(s.complete);
  const scanned = new Set(scannedPaths);
  const selected = unique([...domainPaths, ...boundaryPaths], 'scope role');
  check(
    selected.length === scanned.size &&
      selected.every((path) => scanned.has(path)) &&
      excludedPaths.every((path) => !scanned.has(path)) &&
      unloadedPaths.every((path) => scanned.has(path)),
    'conflicting scope'
  );
  check(
    !complete || (scanned.size > 0 && unloadedPaths.length === 0),
    'empty or unloaded complete scope'
  );
  return {
    domainPaths,
    boundaryPaths,
    scannedPaths,
    excludedPaths,
    unloadedPaths,
    unmatchedGlobs,
    complete
  };
};

const readProject = (value: unknown): ProjectConfigEvidence => {
  const p = exact(value, 'projectConfig', ['chain', 'complete', 'effectiveCompilerOptionsDigest']);
  const chain = list(p.chain, (item) => {
    const file = exact(item, 'config', ['path', 'digest']);
    return { path: text(file.path), digest: optionalDigest(file.digest) };
  });
  unique(
    chain.map((item) => item.path),
    'config path'
  );
  const effectiveCompilerOptionsDigest = optionalDigest(p.effectiveCompilerOptionsDigest);
  const complete = bool(p.complete);
  check(
    complete === (effectiveCompilerOptionsDigest !== null) &&
      (!complete || (chain.length > 0 && chain.every((item) => item.digest !== null))),
    'configuration completeness'
  );
  return { chain, complete, effectiveCompilerOptionsDigest };
};

const readCommand = (value: unknown): CommandEvidence => {
  const c = exact(value, 'required command', ['command', 'status', 'exitCode', 'outputDigest']);
  const row: CommandEvidence = {
    command: text(c.command),
    status: oneOf(c.status, 'passed', 'failed', 'not-run', 'tool-failure'),
    exitCode: c.exitCode === null ? null : number(c.exitCode, 0),
    outputDigest: optionalDigest(c.outputDigest)
  };
  check(consistentCommand(row), 'command status conflicts with exit or output');
  return row;
};

const readFinding = (value: unknown): Finding => {
  const f = exact(value, 'finding', [
    'ruleId',
    'severity',
    'message',
    'path',
    'line',
    'column',
    'fingerprint',
    'baseline'
  ]);
  const ruleId = text(f.ruleId);
  const rule = findRule(ruleId);
  const severity = oneOf(f.severity, 'error', 'warning');
  check(
    rule !== undefined && (ruleId === 'TSA-B03' || severity === rule.severity),
    'unknown rule or wrong severity'
  );
  const message = text(f.message);
  const path = text(f.path);
  const line = number(f.line);
  const column = number(f.column);
  const fingerprint = digest(f.fingerprint);
  check(
    fingerprint === sha256([ruleId, path, line, column, message].join('\0')),
    'finding fingerprint'
  );
  return { ruleId, severity, message, path, line, column, fingerprint, baseline: bool(f.baseline) };
};

const readIdentity = (
  value: unknown,
  scope: ScopeEvidence,
  candidate: Receipt['candidate'],
  toolchain: Receipt['toolchain'],
  policy: Receipt['policy'],
  packageLockDigest: string | null,
  projectConfig: ProjectConfigEvidence,
  requiredCommands: readonly CommandEvidence[]
): IdentityEvidence => {
  const root = exact(value, 'identity', [
    'schemaVersion',
    'sources',
    'sourceDigest',
    'policy',
    'locks',
    'primaryLock',
    'project',
    'gaps',
    'complete',
    'digest'
  ]);
  check(root.schemaVersion === 'ts-assay-identity/0.1', 'identity schema');
  const sources = list(root.sources, (item) => {
    const source = exact(item, 'source', ['path', 'digest', 'byteLength', 'disposition']);
    const path = text(source.path);
    check(
      normalizePortablePath(path) === path && path !== '..' && !path.startsWith('../'),
      'source path'
    );
    const disposition = oneOf(
      source.disposition,
      'analyzed',
      'unloaded',
      'excluded',
      'generated',
      'symlink',
      'unsupported'
    );
    const digestValue = optionalDigest(source.digest);
    const byteLength = source.byteLength === null ? null : number(source.byteLength, 0);
    check(
      disposition === 'symlink'
        ? digestValue === null && byteLength === null
        : digestValue !== null && byteLength !== null,
      'source content identity'
    );
    return { path, digest: digestValue, byteLength, disposition };
  });
  unique(
    sources.map((source) => source.path),
    'source path'
  );
  const scanned = new Set(scope.scannedPaths);
  const excluded = new Set(scope.excludedPaths);
  const unloaded = new Set(scope.unloadedPaths);
  for (const source of sources) {
    switch (source.disposition) {
      case 'analyzed':
        check(scanned.has(source.path) && !unloaded.has(source.path), 'analyzed source scope');
        break;
      case 'unloaded':
        check(scanned.has(source.path) && unloaded.has(source.path), 'unloaded source scope');
        break;
      case 'excluded':
        check(excluded.has(source.path) && !scanned.has(source.path), 'excluded source scope');
        break;
      case 'generated':
      case 'symlink':
      case 'unsupported':
        check(!scanned.has(source.path), 'non-analyzed source scope');
        break;
    }
  }
  check(
    [...scanned, ...excluded].every((path) => sources.some((source) => source.path === path)) &&
      sources.filter((source) => source.disposition === 'unloaded').length === unloaded.size,
    'source inventory'
  );
  check(digest(root.sourceDigest) === sourceSetDigest(sources), 'source-set digest');
  check(candidate.sourceContentDigest === sourceContentDigest(sources), 'candidate source digest');

  const p = exact(root.policy, 'policy identity', [
    'path',
    'raw',
    'rawDigest',
    'normalized',
    'normalizedDigest'
  ]);
  const policyPath = text(p.path);
  const raw = text(p.raw);
  const rawDigest = digest(p.rawDigest);
  const normalizedDigest = digest(p.normalizedDigest);
  const normalized = decodePolicy(parseJson(raw, 'policy'));

  check(policyPath === '.tsassay.json', 'policy path');
  check(rawDigest === sha256(raw), 'raw policy digest');
  check(normalizedDigest === sha256(canonicalJson(normalized)), 'normalized policy digest');
  same(p.normalized, normalized, 'normalized policy');
  check(
    policy.digest === normalizedDigest && policy.profile === normalized.profile,
    'policy binding'
  );

  const locks = list(root.locks, (item) => {
    const lock = exact(item, 'lock', ['path', 'kind', 'digest']);
    const path = text(lock.path);
    check(normalizePortablePath(path) === path, 'lock path');
    return {
      path,
      kind: oneOf(lock.kind, ...lockFiles.map((file) => file.kind)),
      digest: digest(lock.digest)
    };
  });
  unique(
    locks.map((lock) => lock.path),
    'lock path'
  );
  const primaryLock = root.primaryLock === null ? null : text(root.primaryLock);
  const expectedLock = lockBinding(locks);
  const directory = locks[0]?.path.match(/^(?:\.\.\/)*/)?.[0] ?? '';
  const expectedFiles = lockFiles.filter((file) => locks.some((lock) => lock.kind === file.kind));
  check(
    locks.every(
      (lock, index) =>
        lock.kind === expectedFiles[index]?.kind &&
        lock.path === directory + expectedFiles[index]?.name
    ),
    'lock path, kind or order'
  );
  check(
    primaryLock === expectedLock.primaryLock &&
      packageLockDigest === expectedLock.packageLockDigest,
    'lock binding'
  );

  const project = exact(root.project, 'project identity', [
    'references',
    'effectiveCompilerOptions',
    'workspace'
  ]);
  const references = list(project.references, (item) => {
    const reference = exact(item, 'project reference', ['path', 'configPath', 'digest', 'status']);
    const path = text(reference.path);
    const configPath = text(reference.configPath);
    check(
      normalizePortablePath(path) === path && normalizePortablePath(configPath) === configPath,
      'project reference path'
    );
    const status = oneOf(reference.status, 'resolved', 'missing');
    const referenceDigest = optionalDigest(reference.digest);
    check((status === 'resolved') === (referenceDigest !== null), 'project reference evidence');
    return { path, configPath, digest: referenceDigest, status };
  });
  unique(
    references.map((reference) => reference.configPath),
    'project reference'
  );
  const rawOptions: unknown = project.effectiveCompilerOptions;
  const effectiveCompilerOptions = isObject(rawOptions) ? rawOptions : null;
  check((rawOptions === null) === (effectiveCompilerOptions === null), 'compiler options object');
  check(
    effectiveCompilerOptions === null ||
      (!Object.hasOwn(effectiveCompilerOptions, 'configFilePath') &&
        projectConfig.effectiveCompilerOptionsDigest ===
          sha256(canonicalJson(effectiveCompilerOptions))),
    'effective compiler options'
  );
  const w = exact(project.workspace, 'workspace', ['kind', 'path', 'digest', 'supported']);
  const workspace = {
    kind: oneOf(w.kind, 'single-project', 'npm', 'yarn', 'pnpm'),
    path: w.path === null ? null : text(w.path),
    digest: optionalDigest(w.digest),
    supported: bool(w.supported)
  };
  check(
    (workspace.path === null) === (workspace.digest === null) &&
      (workspace.path === null || normalizePortablePath(workspace.path) === workspace.path),
    'workspace identity'
  );
  const gaps = unique(list(root.gaps, text), 'identity gap');
  const expectedGaps = identityGaps(
    {
      evidence: scope,
      generatedPaths: sources
        .filter((source) => source.disposition === 'generated')
        .map((source) => source.path),
      symlinkPaths: sources
        .filter((source) => source.disposition === 'symlink')
        .map((source) => source.path),
      unsupportedPaths: sources
        .filter((source) => source.disposition === 'unsupported')
        .map((source) => source.path),
      domainAbsolutePaths: new Set(),
      boundaryAbsolutePaths: new Set()
    },
    scope.unloadedPaths,
    projectConfig.complete,
    references.every((reference) => reference.status === 'resolved' && reference.digest !== null),
    workspace,
    locks
  );
  same(gaps, expectedGaps, 'identity gaps');
  const complete = bool(root.complete);
  check(
    complete ===
      (scope.complete &&
        projectConfig.complete &&
        references.every(
          (reference) => reference.status === 'resolved' && reference.digest !== null
        ) &&
        workspace.supported &&
        gaps.length === 0),
    'identity completeness'
  );
  const identityBase: Omit<IdentityEvidence, 'digest'> = {
    schemaVersion: 'ts-assay-identity/0.1',
    sources,
    sourceDigest: digest(root.sourceDigest),
    policy: { path: policyPath, raw, rawDigest, normalized, normalizedDigest },
    locks,
    primaryLock,
    project: { references, effectiveCompilerOptions, workspace },
    gaps,
    complete
  };
  const binding = {
    identity: identityBase,
    candidate,
    toolchain,
    policy,
    projectConfig,
    packageLockDigest,
    scope,
    requiredCommands
  };
  const identityDigest = digest(root.digest);
  check(identityDigest === sha256(canonicalJson(binding)), 'identity binding digest');
  return { ...identityBase, digest: identityDigest };
};

const readVerdict = (value: unknown): Verdict => {
  check(isObject(value), 'verdict');
  const kind = oneOf(value.kind, 'Pass', 'Fail', 'Inconclusive', 'ToolFailure');
  switch (kind) {
    case 'Pass':
      exact(value, 'Pass', ['kind']);
      return { kind };
    case 'Fail':
      return {
        kind,
        findings: list(exact(value, 'Fail', ['kind', 'findings']).findings, readFinding)
      };
    case 'Inconclusive':
      return { kind, reason: text(exact(value, 'Inconclusive', ['kind', 'reason']).reason) };
    case 'ToolFailure':
      return { kind, error: text(exact(value, 'ToolFailure', ['kind', 'error']).error) };
  }
};

// Freeze the recorded v0.1/v0.2 caveats independently of the analyzer. A Pass
// cannot carry an additional failure diagnostic or omit its scope limitations.
const staticLimits = [
  'Static observations are limited to selected TypeScript/TSX files and configured rules.',
  'Readonly evidence is compile-time surface evidence, not deep runtime immutability.',
  'No finding set proves business correctness, runtime validation completeness, security, or purity.'
];

const validateLegacy = (r: LegacyReceipt): void => {
  // Older producers did not encode their full decision inputs. Check the
  // observable invariants without assuming that a missing freshness flag was true.
  const blocked = r.findings.filter((f) => !f.baseline && f.severity === 'error');
  const failed = r.requiredCommands.some((row) => row.status === 'failed');
  const broken =
    r.requiredCommands.some((row) => row.status === 'tool-failure') ||
    r.projectConfig?.complete === false;
  const missingLock = r.mode === 'verify' && r.packageLockDigest === null;
  const missingLockReason = 'No package-lock.json was available to bind the npm dependency graph.';
  const incomplete =
    !r.scope.complete || missingLock || r.requiredCommands.some((row) => row.status === 'not-run');
  const verdict = r.verdict;

  // WP0 decided analyzer failures before scope, findings and command outcomes.
  // Only its final missing-lock override could replace that ToolFailure.
  const prefix = 'Analyzer/project failure: ';
  const analyzerErrors = r.authorityLimitations
    .filter((entry) => entry.startsWith(prefix))
    .map((entry) => entry.slice(prefix.length));
  if (r.toolchain.cli === '0.1.0' && analyzerErrors.length > 0) {
    check(
      missingLock
        ? verdict.kind === 'Inconclusive' && verdict.reason === missingLockReason
        : verdict.kind === 'ToolFailure' && verdict.error === analyzerErrors.join('; '),
      'legacy verdict contradicts analyzer failure'
    );
    return;
  }

  switch (verdict.kind) {
    case 'Pass':
      check(
        !broken &&
          !incomplete &&
          !failed &&
          blocked.length === 0 &&
          (r.mode === 'scan' || r.requiredCommands.length > 0),
        'unsupported legacy Pass'
      );
      break;
    case 'Fail':
      check(
        !broken ||
          (r.toolchain.cli === '0.1.0' && blocked.length > 0 && r.projectConfig?.complete === true),
        'legacy failure masks broken producer'
      );
      same(verdict.findings, blocked, 'legacy blocking findings');
      check(failed || blocked.length > 0, 'unsupported legacy Fail');
      break;
    case 'Inconclusive': {
      const reason = verdict.reason;
      const stale =
        reason === 'Observed source/policy/configuration/lock inputs changed during execution.' &&
        r.authorityLimitations.some(
          (entry) => entry === reason || entry.startsWith('Input freshness failed;')
        );
      const noLock = missingLock && reason === missingLockReason;
      const partial =
        reason === 'Requested source scope was not completely observed.' && !r.scope.complete;
      const pending =
        r.requiredCommands.some((row) => row.status === 'not-run') &&
        reason ===
          (r.mode === 'scan'
            ? 'scan does not execute required command evidence.'
            : 'Required evidence was not run.');
      const empty =
        r.mode === 'verify' &&
        r.requiredCommands.length === 0 &&
        reason === 'No required verification command was declared.';
      const identityGap =
        r.toolchain.cli === producerVersion &&
        reason === 'Project/source identity evidence is incomplete.' &&
        r.authorityLimitations.includes(reason);
      check(
        stale ||
          noLock ||
          partial ||
          pending ||
          empty ||
          identityGap ||
          (r.toolchain.cli === producerVersion &&
            reason === analysisCancelledReason &&
            r.authorityLimitations.includes(reason)),
        'unsupported legacy Inconclusive'
      );
      // WP0 could report a missing lock or incomplete scope ahead of known failures.
      const historical = r.toolchain.cli === '0.1.0' && (noLock || partial || stale);
      check(
        historical || (!broken && !failed && blocked.length === 0),
        'legacy Inconclusive masks a failure'
      );
      break;
    }
    case 'ToolFailure':
      check(
        broken ||
          r.authorityLimitations.some(
            (reason) => verdict.error.includes(reason) || reason.includes(verdict.error)
          ),
        'unsupported legacy ToolFailure'
      );
  }
};

export const readReceipt = (input: string | Uint8Array): RecordedReceipt => {
  const value = parse(input);
  check(isObject(value), 'root');
  const schemaVersion = oneOf(
    value.schemaVersion,
    'ts-assay-receipt/0.1',
    'ts-assay-receipt/0.2',
    'ts-assay-receipt/0.3',
    'ts-assay-receipt/0.4'
  );
  const legacy = schemaVersion === 'ts-assay-receipt/0.1';
  const structured = schemaVersion === 'ts-assay-receipt/0.4';
  const identified = structured || schemaVersion === 'ts-assay-receipt/0.3';
  const early = legacy && !Object.hasOwn(value, 'projectConfig');
  const r = exact(value, 'receipt', [
    'schemaVersion',
    'mode',
    'generatedAt',
    'candidate',
    'policy',
    'toolchain',
    'ruleCatalogDigest',
    'packageLockDigest',
    'scope',
    'findings',
    'findingsDigest',
    'requiredCommands',
    'authoritative',
    'authorityLimitations',
    'verdict',
    'artifacts',
    ...(early ? [] : ['projectConfig']),
    ...(legacy ? [] : ['decisionInputs']),
    ...(identified ? ['identity'] : [])
  ]);
  const mode = oneOf(r.mode, 'scan', 'verify');
  const generatedAt = text(r.generatedAt);
  check(
    Number.isFinite(Date.parse(generatedAt)) && new Date(generatedAt).toISOString() === generatedAt,
    'generatedAt'
  );
  const c = exact(r.candidate, 'candidate', ['revision', 'sourceContentDigest']);
  const revision = c.revision === null ? null : text(c.revision);
  check(revision === null || /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision), 'revision');
  const candidate = { revision, sourceContentDigest: optionalDigest(c.sourceContentDigest) };
  const p = exact(r.policy, 'policy', ['profile', 'digest']);
  const policy = {
    profile: p.profile === null ? null : oneOf(p.profile, 'new', 'converge'),
    digest: optionalDigest(p.digest)
  };
  const t = exact(r.toolchain, 'toolchain', ['node', 'typescript', 'cli', 'packageManager']);
  const toolchain = {
    node: text(t.node),
    typescript: text(t.typescript),
    cli: text(t.cli),
    packageManager: text(t.packageManager)
  };
  check(
    toolchain.cli === producerVersion || (legacy && toolchain.cli === '0.1.0'),
    'producer version'
  );
  check(!early || toolchain.cli === '0.1.0', 'missing project configuration');
  check(
    /^v\d+\.\d+\.\d+$/.test(toolchain.node) &&
      /^npm (?:\d+\.\d+\.\d+|unavailable)$/.test(toolchain.packageManager) &&
      toolchain.typescript === ts.version,
    'toolchain'
  );
  check(r.ruleCatalogDigest === ruleCatalogDigest, 'rule catalog');
  const verdict = readVerdict(r.verdict);
  const authoritative = bool(r.authoritative);
  check(
    authoritative === (mode === 'verify' && verdict.kind === 'Pass'),
    'authority conflicts with verdict'
  );
  check(
    toolchain.packageManager !== 'npm unavailable' || verdict.kind === 'ToolFailure',
    'missing npm producer'
  );
  const scope = readScope(r.scope);
  const packageLockDigest = optionalDigest(r.packageLockDigest);
  const findings = list(r.findings, readFinding);
  unique(
    findings.map((f) => f.fingerprint),
    'finding'
  );
  const observed = new Set(scope.scannedPaths);
  check(
    findings.every((f) => observed.has(f.path) && (!f.baseline || policy.profile === 'converge')),
    'finding scope or baseline'
  );
  const findingsDigest = digest(r.findingsDigest);
  check(findingsDigest === sha256(canonicalJson(findings)), 'findings digest');
  const decodeRows = (): readonly CommandEvidence[] => {
    if (!structured) return list(r.requiredCommands, readCommand);
    check(isObject(r.identity) && isObject(r.identity.policy), 'missing execution policy');
    const policy = decodePolicy(parseJson(text(r.identity.policy.raw), 'policy'));
    check(policy.schemaVersion === 'ts-assay-policy/0.2', 'expected structured command policy');
    const projected = replayCommands(
      r.requiredCommands,
      policy.requiredCommands,
      digest(r.identity.sourceDigest),
      mode
    );
    same(r.requiredCommands, projected, 'command evidence differs from raw execution');
    return projected;
  };
  const requiredCommands = decodeRows();
  const observedCommands = unique(
    requiredCommands.map((row) => row.command),
    'required command'
  );
  check(
    mode !== 'scan' || requiredCommands.every((row) => row.status === 'not-run'),
    'scan claimed command execution'
  );
  const authorityLimitations = list(r.authorityLimitations, text);
  if (verdict.kind === 'Pass')
    same(authorityLimitations, staticLimits, 'contradictory Pass diagnostics');
  const absent = candidate.sourceContentDigest === null;
  const projectConfig = early ? undefined : readProject(r.projectConfig);
  let identity: IdentityEvidence | null | undefined = identified ? null : undefined;
  if (identified) {
    check(projectConfig !== undefined, 'project configuration');
    if (absent) check(r.identity === null, 'unexpected failed-run identity');
    else {
      check(r.identity !== null, 'missing identity evidence');
      identity = readIdentity(
        r.identity,
        scope,
        candidate,
        toolchain,
        policy,
        packageLockDigest,
        projectConfig,
        requiredCommands
      );
    }
  }
  const artifacts = {
    sarifDigest: digest(exact(r.artifacts, 'artifacts', ['sarifDigest']).sarifDigest)
  };
  const reconstructedSarif = identified
    ? toSarif('', findings, toolchain.cli, {
        identity: identity ?? null,
        evidenceGaps: authorityLimitations
      })
    : toSarif('', findings, toolchain.cli);
  check(artifacts.sarifDigest === sha256(canonicalJson(reconstructedSarif)), 'SARIF digest');
  check(
    absent === (policy.profile === null) && absent === (policy.digest === null),
    'partial identity'
  );
  if (absent)
    check(
      verdict.kind === 'ToolFailure' &&
        revision === null &&
        scope.scannedPaths.length === 0 &&
        packageLockDigest === null &&
        requiredCommands.length === 0,
      'missing identity'
    );
  const common = {
    mode,
    generatedAt,
    candidate,
    policy,
    toolchain,
    ruleCatalogDigest,
    packageLockDigest,
    scope,
    findings,
    findingsDigest,
    requiredCommands,
    verdict,
    authoritative,
    authorityLimitations,
    artifacts
  };
  if (schemaVersion === 'ts-assay-receipt/0.1') {
    const receipt: LegacyReceipt = {
      ...common,
      schemaVersion,
      ...(early ? {} : { projectConfig: readProject(r.projectConfig) })
    };
    validateLegacy(receipt);
    return receipt;
  }
  const cancelled =
    isObject(r.decisionInputs) && Object.hasOwn(r.decisionInputs, 'analysisCancelled');
  const info = exact(r.decisionInputs, 'decisionInputs', [
    'expectedCommands',
    'inputsFresh',
    'toolFailures',
    ...(cancelled ? ['analysisCancelled'] : [])
  ]);
  if (cancelled) {
    check(
      identified &&
        !absent &&
        info.analysisCancelled === true &&
        (mode === 'scan' || requiredCommands.every((command) => command.status === 'passed')),
      'invalid analysis cancellation'
    );
  }
  const decisionInputs: DecisionInputs = {
    expectedCommands: list(info.expectedCommands, text),
    inputsFresh: bool(info.inputsFresh),
    toolFailures: list(info.toolFailures, text),
    ...(cancelled ? { analysisCancelled: true } : {})
  };
  same(decisionInputs.expectedCommands, observedCommands, 'required-command inventory');
  if (identity !== undefined && identity !== null) {
    check(
      structured === (identity.policy.normalized.schemaVersion === 'ts-assay-policy/0.2'),
      'wrong command schema'
    );
    same(
      decisionInputs.expectedCommands,
      identity.policy.normalized.requiredCommands.map(commandName),
      'policy required-command inventory'
    );
  }
  check(projectConfig !== undefined, 'project configuration');
  const receipt: Receipt | Version2Receipt = identified
    ? {
        ...common,
        schemaVersion,
        identity: identity ?? null,
        projectConfig,
        decisionInputs
      }
    : {
        ...common,
        schemaVersion,
        projectConfig,
        decisionInputs
      };
  const decision = decide(receipt);
  same(verdict, decision.verdict, 'decision evidence contradicts verdict');
  const prefix = authorityLimitations.slice(
    0,
    authorityLimitations.length - decision.limitations.length
  );
  if (absent) same(prefix, [], 'unexpected analyzer evidence');
  else if (verdict.kind !== 'ToolFailure' || prefix.length !== 1)
    same(prefix, staticLimits, 'invalid analyzer limitations');
  else
    oneOf(
      prefix[0],
      'The TypeScript project could not be loaded.',
      'The TypeScript project configuration could not be loaded.'
    );
  same(
    authorityLimitations,
    [...prefix, ...decision.limitations],
    'contradictory decision diagnostics'
  );
  return receipt;
};
