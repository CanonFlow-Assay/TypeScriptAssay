import type { CommandEvidence, Receipt, Verdict } from './model.js';

export type DecisionEvidence = Pick<
  Receipt,
  | 'mode'
  | 'decisionInputs'
  | 'findings'
  | 'scope'
  | 'projectConfig'
  | 'packageLockDigest'
  | 'requiredCommands'
> &
  Partial<Pick<Receipt, 'identity'>>;

export const analysisCancelledReason = 'Analysis cancelled before the receipt was finalized.';

export interface Decision {
  readonly verdict: Verdict;
  readonly authoritative: boolean;
  readonly limitations: readonly string[];
}

export const exitCode = (kind: Verdict['kind'], legacy = false): number => {
  switch (kind) {
    case 'Pass':
      return 0;
    case 'Fail':
      return 1;
    case 'Inconclusive':
      return 2;
    case 'ToolFailure':
      return legacy ? 2 : 3;
  }
};

export const launchFailure = (code: number | null): boolean =>
  code === null || code === 126 || code === 127 || code === 9009;

export const consistentCommand = (row: CommandEvidence): boolean => {
  const { status, exitCode: code, outputDigest } = row;
  if (status === 'not-run') return code === null && outputDigest === null;
  if (outputDigest === null || !/^[a-f0-9]{64}$/.test(outputDigest)) return false;
  switch (status) {
    case 'passed':
      return code === 0;
    case 'failed':
      return code !== null && Number.isSafeInteger(code) && code > 0 && !launchFailure(code);
    case 'incomplete':
      return row.execution !== undefined;
    case 'tool-failure':
      return row.execution !== undefined || launchFailure(code);
  }
};

// Collect all observations first. A higher-priority verdict never erases a lower-priority fact.
export const decide = (evidence: DecisionEvidence): Decision => {
  const { mode, decisionInputs, scope, requiredCommands, findings } = evidence;
  const { expectedCommands, toolFailures, inputsFresh } = decisionInputs;
  const blocking = findings.filter((item) => item.severity === 'error' && !item.baseline);
  const failed = requiredCommands.filter((row) => row.status === 'failed');
  const missing = requiredCommands.filter((row) => row.status === 'not-run');
  const inconsistent =
    new Set(expectedCommands).size !== expectedCommands.length ||
    expectedCommands.length !== requiredCommands.length ||
    requiredCommands.some(
      (row, index) =>
        row.command.trim() === '' ||
        row.command !== expectedCommands.at(index) ||
        !consistentCommand(row) ||
        (mode === 'scan' && row.status !== 'not-run')
    );
  const failures = [
    ...toolFailures,
    ...(!evidence.projectConfig.complete && toolFailures.length === 0
      ? ['Project configuration failed to load.']
      : []),
    ...(inconsistent ? ['Contradictory required-command evidence.'] : []),
    ...requiredCommands
      .filter((row) => row.status === 'tool-failure')
      .map(
        (row) =>
          'Required command failed to execute: ' +
          row.command +
          (row.execution ? ' (' + row.execution.outcome + ')' : '')
      )
  ];
  const gaps = [
    ...(decisionInputs.analysisCancelled ? [analysisCancelledReason] : []),
    ...requiredCommands
      .filter((row) => row.status === 'incomplete')
      .map(
        (row) =>
          'Incomplete required command: ' +
          row.command +
          ' (' +
          String(row.execution?.outcome) +
          ')'
      ),
    ...(!scope.complete || scope.scannedPaths.length === 0 || scope.unloadedPaths.length > 0
      ? ['Requested source scope was not completely observed.']
      : []),
    ...(!evidence.identity?.complete &&
    evidence.identity !== undefined &&
    evidence.identity !== null
      ? ['Project/source identity evidence is incomplete.', ...evidence.identity.gaps]
      : []),
    ...(!inputsFresh
      ? ['Observed source/policy/configuration/lock inputs changed during execution.']
      : []),
    ...(mode === 'verify' && evidence.packageLockDigest === null && !evidence.identity?.locks.length
      ? ['No package-lock.json was available to bind the npm dependency graph.']
      : []),
    ...(mode === 'verify' && expectedCommands.length === 0
      ? ['No required verification command was declared.']
      : []),
    ...(missing.length > 0
      ? [
          mode === 'scan'
            ? 'scan does not execute required command evidence.'
            : 'Required evidence was not run.'
        ]
      : [])
  ];
  const limitations = [
    ...failures,
    ...(blocking.length > 0 ? ['Blocking static-policy findings were observed.'] : []),
    ...failed.map((row) => 'Required command failed: ' + row.command),
    ...gaps
  ];
  if (failures.length > 0)
    return {
      verdict: { kind: 'ToolFailure', error: failures.join('; ') },
      authoritative: false,
      limitations
    };
  if (blocking.length > 0 || failed.length > 0)
    return { verdict: { kind: 'Fail', findings: blocking }, authoritative: false, limitations };
  const reason = gaps[0];
  if (reason !== undefined)
    return { verdict: { kind: 'Inconclusive', reason }, authoritative: false, limitations };
  return { verdict: { kind: 'Pass' }, authoritative: mode === 'verify', limitations };
};

export { legacyReceipt } from './legacy.js';
export type { LegacyProjectionInputs } from './legacy.js';
