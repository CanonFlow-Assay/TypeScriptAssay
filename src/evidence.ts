import { setImmediate as nextTurn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { capture } from './process-owner.js';
import { decodeCapture, pending, projectCommand, stopAfter } from './command-evidence.js';
import { commandName } from './commands.js';
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { canonicalJson, sha256 } from './canonical.js';
import { ruleCatalogDigest } from './catalog.js';
import { analyze } from './analyzer.js';
import {
  captureLocks,
  captureSources,
  identityGaps,
  sourceContentDigest,
  sourceSetDigest,
  workspaceEvidence
} from './identity.js';
import type { CommandEvidence, DecisionInputs, IdentityEvidence, Receipt } from './model.js';
import { loadPolicy } from './policy.js';
import type { LoadedPolicy } from './policy.js';
import { resolveScope } from './scope.js';
import { decide, legacyReceipt } from './verdict.js';
import type { LegacyProjectionInputs } from './verdict.js';
import { producerVersion } from './version.js';
import { readReceipt } from './receipt.js';
import { toSarif } from './sarif.js';
export { toSarif } from './sarif.js';

export const installedNpmVersion = (): string => {
  try {
    const version = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
    return /^\d+\.\d+\.\d+$/.test(version) ? version : 'unavailable';
  } catch {
    return 'unavailable';
  }
};

const gitRevision = (root: string): string | null => {
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return null;
  }
};

const clock = (controlledClock: string | undefined): string => {
  if (controlledClock !== undefined) return controlledClock;
  const environmentClock = process.env.TS_ASSAY_CLOCK;
  return environmentClock === undefined ? new Date().toISOString() : environmentClock;
};

export const runtimeToolchain = (): Receipt['toolchain'] => ({
  node: process.version,
  packageManager: `npm ${installedNpmVersion()}`,
  typescript: ts.version,
  cli: producerVersion
});

export interface Evaluation {
  readonly receipt: Receipt;
  readonly sarif: Record<string, unknown>;
  readonly legacy: LegacyProjectionInputs;
}

const prepare = (
  loaded: LoadedPolicy,
  mode: 'scan' | 'verify',
  controlledClock?: string,
  invocationTarget?: string
) => {
  const selectedTarget = resolve(invocationTarget ?? loaded.root);
  const scope = resolveScope(loaded.root, loaded.policy);
  const beforeSources = captureSources(loaded.root, scope);
  const legacySourceContentDigest = sha256(
    scope.evidence.scannedPaths
      .slice()
      .sort((left, right) => left.localeCompare(right))
      .map((path) => `${path}\u0000${readFileSync(resolve(loaded.root, path), 'utf8')}`)
      .join('\u0000')
  );
  const legacyPolicyDigest = sha256(
    canonicalJson(
      Object.fromEntries(Object.entries(loaded.policy).filter(([key]) => key !== 'generatedGlobs'))
    )
  );
  const beforePolicy = loaded.rawDigest;
  const beforeLocks = captureLocks(loaded.root);
  const beforeWorkspace = workspaceEvidence(loaded.root);
  const analysis = analyze(loaded.root, loaded.policy, scope);
  const observedSources = captureSources(loaded.root, scope, analysis.scope.unloadedPaths);
  const revision = gitRevision(loaded.root);
  const sourceDigest = sourceSetDigest(observedSources);
  const fresh = (): boolean => {
    try {
      const afterScope = resolveScope(loaded.root, loaded.policy);
      const afterAnalysis = analyze(loaded.root, loaded.policy, afterScope);
      const afterPolicy = loadPolicy(selectedTarget);
      const referencesFresh = analysis.projectIdentity.references.every((reference) => {
        const path = resolve(loaded.root, reference.configPath);
        return (
          reference.digest !== null &&
          existsSync(path) &&
          reference.digest === sha256(readFileSync(path))
        );
      });
      return (
        revision === gitRevision(loaded.root) &&
        canonicalJson(beforeSources) === canonicalJson(captureSources(loaded.root, afterScope)) &&
        beforePolicy === sha256(readFileSync(loaded.path)) &&
        afterPolicy.path === loaded.path &&
        afterPolicy.root === loaded.root &&
        afterPolicy.rawDigest === beforePolicy &&
        canonicalJson(beforeLocks) === canonicalJson(captureLocks(loaded.root)) &&
        canonicalJson(beforeWorkspace) === canonicalJson(workspaceEvidence(loaded.root)) &&
        canonicalJson(scope.evidence.scannedPaths) ===
          canonicalJson(afterScope.evidence.scannedPaths) &&
        canonicalJson(analysis.projectConfig) === canonicalJson(afterAnalysis.projectConfig) &&
        canonicalJson(analysis.projectIdentity.references) ===
          canonicalJson(afterAnalysis.projectIdentity.references) &&
        analysis.projectConfig.chain.every((config) => {
          const path = resolve(loaded.root, config.path);
          return (
            config.digest !== null &&
            existsSync(path) &&
            config.digest === sha256(readFileSync(path))
          );
        }) &&
        referencesFresh
      );
    } catch {
      return false;
    }
  };
  let previousFresh = true;
  const checkpoint = (index: number) => {
    if (
      loaded.policy.schemaVersion === 'ts-assay-policy/0.2' &&
      index + 1 < loaded.policy.requiredCommands.length
    ) {
      previousFresh = fresh() && previousFresh;
    }
  };
  const finalChecks = () => ({
    inputsFresh: fresh() && previousFresh,
    toolchain: runtimeToolchain()
  });
  const finish = (
    commands: readonly CommandEvidence[],
    { inputsFresh, toolchain } = finalChecks(),
    cancelled = false
  ): Evaluation => {
    const cancellation: Pick<DecisionInputs, 'analysisCancelled'> = cancelled
      ? { analysisCancelled: true }
      : {};
    const sortedFindings = [...analysis.findings].sort(
      (left, right) =>
        left.path.localeCompare(right.path) ||
        left.line - right.line ||
        left.column - right.column ||
        left.ruleId.localeCompare(right.ruleId) ||
        left.message.localeCompare(right.message)
    );
    const referencesComplete = analysis.projectIdentity.references.every(
      (reference) => reference.status === 'resolved' && reference.digest !== null
    );
    const gaps = identityGaps(
      scope,
      analysis.scope.unloadedPaths,
      analysis.projectConfig.complete,
      referencesComplete,
      analysis.projectIdentity.workspace
    );
    const packageLockDigest =
      beforeLocks.locks.find((lock) => lock.kind === 'package-lock')?.digest ??
      beforeLocks.locks[0]?.digest ??
      null;
    const candidate = {
      revision,
      sourceContentDigest: sourceContentDigest(observedSources)
    };
    const identityBase: Omit<IdentityEvidence, 'digest'> = {
      schemaVersion: 'ts-assay-identity/0.1',
      sources: observedSources,
      sourceDigest,
      policy: {
        path: '.tsassay.json',
        raw: loaded.raw,
        rawDigest: loaded.rawDigest,
        normalized: loaded.policy,
        normalizedDigest: loaded.digest
      },
      locks: beforeLocks.locks,
      primaryLock: beforeLocks.primaryLock,
      project: analysis.projectIdentity,
      gaps,
      complete:
        analysis.scope.complete &&
        analysis.projectConfig.complete &&
        referencesComplete &&
        analysis.projectIdentity.workspace.supported &&
        gaps.length === 0
    };
    const identity = {
      ...identityBase,
      digest: sha256(
        canonicalJson({
          identity: identityBase,
          candidate,
          toolchain,
          policy: { profile: loaded.policy.profile, digest: loaded.digest },
          projectConfig: analysis.projectConfig,
          packageLockDigest,
          scope: analysis.scope,
          requiredCommands: commands
        })
      )
    };
    const facts = {
      mode,
      identity,
      decisionInputs: {
        ...cancellation,
        expectedCommands: loaded.policy.requiredCommands.map(commandName),
        inputsFresh,
        toolFailures:
          toolchain.packageManager === 'npm unavailable'
            ? [...analysis.toolFailures, 'Cannot determine npm producer version.']
            : analysis.toolFailures
      },
      scope: analysis.scope,
      projectConfig: analysis.projectConfig,
      findings: sortedFindings,
      requiredCommands: commands,
      packageLockDigest
    };
    const decision = decide(facts);
    const authorityLimitations = [...analysis.analysisLimitations, ...decision.limitations];
    const sarif = toSarif(loaded.root, sortedFindings, producerVersion, {
      identity,
      evidenceGaps: authorityLimitations
    });
    const receipt: Receipt = {
      schemaVersion:
        loaded.policy.schemaVersion === 'ts-assay-policy/0.2'
          ? 'ts-assay-receipt/0.4'
          : 'ts-assay-receipt/0.3',
      ...facts,
      generatedAt: clock(controlledClock),
      candidate,
      policy: { profile: loaded.policy.profile, digest: loaded.digest },
      ruleCatalogDigest,
      toolchain,
      findingsDigest: sha256(canonicalJson(sortedFindings)),
      verdict: decision.verdict,
      authoritative: decision.authoritative,
      authorityLimitations,
      artifacts: { sarifDigest: sha256(canonicalJson(sarif)) }
    };
    return {
      receipt,
      sarif,
      legacy: {
        sourceContentDigest: legacySourceContentDigest,
        policyDigest: legacyPolicyDigest,
        effectiveCompilerOptionsDigest: analysis.legacyCompilerOptionsDigest
      }
    };
  };

  return { sourceDigest, checkpoint, finish, finalChecks };
};

// Compiler API work is synchronous. A signal received in that work may still
// be queued even on entering the next check phase. Cross a full poll turn
// before launching another producer or committing the final verdict.
const deliverSignals = async (): Promise<void> => {
  await nextTurn();
  await nextTurn();
};

export const evaluateOwned = async (
  loaded: LoadedPolicy,
  mode: 'scan' | 'verify',
  signal: AbortSignal,
  controlledClock?: string,
  invocationTarget?: string
): Promise<Evaluation> => {
  const { sourceDigest, checkpoint, finish, finalChecks } = prepare(
    loaded,
    mode,
    controlledClock,
    invocationTarget
  );
  const commands: CommandEvidence[] = [];
  let stopped = mode === 'scan';
  for (const command of loaded.policy.requiredCommands) {
    if (stopped) {
      commands.push(pending(command));
      continue;
    }
    await deliverSignals();
    const result = await capture(command, loaded.root, sourceDigest, signal);
    commands.push(projectCommand(command, result));
    stopped = stopAfter(result);
    if (!stopped) checkpoint(commands.length - 1);
  }
  const checks = finalChecks();
  // finish() itself does synchronous work. Hold this projection until a full
  // poll turn has delivered signals queued while building the receipt and SARIF.
  const completed = finish(commands, checks);
  await deliverSignals();
  // Cancellation cutoff. Interrupted commands already carry partial evidence.
  // Only rebuild the decision for interrupted analysis, reusing all captures.
  const cancelled =
    signal.aborted && (mode === 'scan' || commands.every((command) => command.status === 'passed'));
  return cancelled ? finish(commands, checks, true) : completed;
};

export const evaluate = (
  loaded: LoadedPolicy,
  mode: 'scan' | 'verify',
  controlledClock?: string,
  invocationTarget?: string
): Evaluation => {
  const { sourceDigest, checkpoint, finish } = prepare(
    loaded,
    mode,
    controlledClock,
    invocationTarget
  );
  let stopped = mode === 'scan';
  const rows = loaded.policy.requiredCommands.map((spec, index) => {
    if (stopped) return pending(spec);
    const raw = execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./sync-entry.js', import.meta.url)), sourceDigest],
      {
        cwd: loaded.root,
        encoding: 'utf8',
        input: JSON.stringify(spec),
        timeout: 130000,
        maxBuffer: 16 * 1024 * 1024
      }
    );
    const capture = decodeCapture(JSON.parse(raw), spec, sourceDigest);
    stopped = stopAfter(capture);
    if (!stopped) checkpoint(index);
    return projectCommand(spec, capture);
  });
  return finish(rows);
};

export const toolFailureEvaluation = (
  mode: 'scan' | 'verify',
  error: string,
  controlledClock?: string
): Evaluation => {
  const facts = {
    mode,
    identity: null,
    decisionInputs: { expectedCommands: [], inputsFresh: false, toolFailures: [error] },
    packageLockDigest: null,
    projectConfig: { chain: [], effectiveCompilerOptionsDigest: null, complete: false },
    scope: {
      scannedPaths: [],
      domainPaths: [],
      boundaryPaths: [],
      excludedPaths: [],
      unloadedPaths: [],
      unmatchedGlobs: [],
      complete: false
    },
    findings: [],
    requiredCommands: []
  };
  const decision = decide(facts);
  const sarif = toSarif('', [], producerVersion, {
    identity: null,
    evidenceGaps: decision.limitations
  });
  return {
    receipt: {
      schemaVersion: 'ts-assay-receipt/0.3',
      ...facts,
      generatedAt: clock(controlledClock),
      candidate: { revision: null, sourceContentDigest: null },
      policy: { profile: null, digest: null },
      ruleCatalogDigest,
      toolchain: runtimeToolchain(),
      findingsDigest: sha256(canonicalJson([])),
      verdict: decision.verdict,
      authoritative: decision.authoritative,
      authorityLimitations: decision.limitations,
      artifacts: { sarifDigest: sha256(canonicalJson(sarif)) }
    },
    sarif,
    legacy: {
      sourceContentDigest: null,
      policyDigest: null,
      effectiveCompilerOptionsDigest: null
    }
  };
};

type CreatedArtifact = { readonly path: string; readonly fd: number };

// Keep the descriptor open through rollback so a replacement cannot reuse the
// inode. Never follow a symlink when deciding whether to remove a name.
const stillOwned = ({ path, fd }: CreatedArtifact): boolean => {
  const created = fstatSync(fd, { bigint: true });
  const current = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  return current?.dev === created.dev && current.ino === created.ino;
};

const writeExclusivePair = (
  sarifPath: string,
  sarif: string,
  jsonPath: string,
  json: string
): void => {
  const created: CreatedArtifact[] = [];
  const save = (path: string, content: string): void => {
    const fd = openSync(path, 'wx');
    created.push({ path, fd });
    writeFileSync(fd, content);
  };
  const errors: unknown[] = [];
  try {
    save(sarifPath, sarif);
    save(jsonPath, json);
    if (!created.every(stillOwned)) throw new Error('Partial artifact replaced during creation.');
  } catch (error) {
    errors.push(error);
    for (const file of created.reverse()) {
      try {
        if (stillOwned(file)) unlinkSync(file.path);
      } catch (rollbackError) {
        errors.push(rollbackError);
      }
    }
  } finally {
    for (const file of created) {
      try {
        closeSync(file.fd);
      } catch (closeError) {
        errors.push(closeError);
      }
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, 'Could not save partial artifacts.');
};

export const writeArtifacts = (
  evaluation: Evaluation,
  jsonPath: string,
  sarifPath: string,
  legacy = false,
  creation: 'normal' | 'exclusive' = 'normal'
): void => {
  const sarif = canonicalJson(
    legacy
      ? toSarif('', evaluation.receipt.findings, evaluation.receipt.toolchain.cli)
      : evaluation.sarif
  );
  const json = canonicalJson(
    legacy
      ? legacyReceipt(evaluation.receipt, sha256(sarif), evaluation.legacy)
      : evaluation.receipt
  );
  const receipt = readReceipt(json);
  if (receipt.artifacts.sarifDigest !== sha256(sarif))
    throw new Error('SARIF differs from receipt');
  if (creation === 'exclusive') {
    if (receipt.authoritative || receipt.verdict.kind !== 'Inconclusive')
      throw new Error('Expected a partial receipt.');
    writeExclusivePair(sarifPath, sarif, jsonPath, json);
    return;
  }
  mkdirSync(dirname(resolve(jsonPath)), { recursive: true });
  mkdirSync(dirname(resolve(sarifPath)), { recursive: true });
  writeFileSync(sarifPath, sarif);
  writeFileSync(jsonPath, json);
};

export const artifactHash = (path: string): string | null =>
  existsSync(path) ? sha256(readFileSync(path)) : null;
