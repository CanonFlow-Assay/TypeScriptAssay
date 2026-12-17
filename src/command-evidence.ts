import { canonicalJson, sha256 } from './canonical.js';
import { commandName, maxBytes, record, requireFact } from './commands.js';
import type { CommandSpec, Declaration } from './commands.js';
import type { CommandEvidence } from './model.js';
import type { Capture, Termination } from './process-owner.js';
import { decodeReport } from './test-report.js';
import type { TestReport } from './test-report.js';

type Outcome =
  | Termination
  | 'passed'
  | 'failed'
  | 'missing'
  | 'zero-tests'
  | 'skipped'
  | 'count-mismatch'
  | 'wrong-source'
  | 'stale'
  | 'malformed'
  | 'contradiction';
export interface Execution {
  readonly capture: Capture;
  readonly outcome: Outcome;
  readonly report: TestReport | null;
}

export const pending = (spec: Declaration): CommandEvidence => ({
  command: commandName(spec),
  status: 'not-run',
  exitCode: null,
  outputDigest: null
});

const assess = (spec: CommandSpec, capture: Capture): Execution => {
  const { termination, exitCode, stdout, runId, sourceDigest } = capture;
  const result = (outcome: Outcome, report: TestReport | null = null): Execution => ({
    capture,
    outcome,
    report
  });
  if (termination !== 'exited') return result(termination);
  if (spec.kind === 'check') return result(exitCode === 0 ? 'passed' : 'failed');
  if (stdout === '') return result(exitCode === 0 ? 'missing' : 'malformed');
  let report: TestReport;
  try {
    report = decodeReport(spec.format, Buffer.from(stdout, 'base64'));
  } catch {
    return result('malformed');
  }
  if (report.sourceDigest !== sourceDigest) return result('wrong-source', report);
  if (report.runId !== runId) return result('stale', report);
  if ((exitCode === 0) !== (report.failed === 0)) return result('contradiction', report);
  if (report.failed > 0) return result('failed', report);
  if (report.tests.length === 0) return result('zero-tests', report);
  if (report.skipped > 0) return result('skipped', report);
  if (report.passed !== spec.expectedTests) return result('count-mismatch', report);
  return result('passed', report);
};

const statusFor = (outcome: Outcome): CommandEvidence['status'] => {
  switch (outcome) {
    case 'passed':
    case 'failed':
      return outcome;
    case 'cancelled':
    case 'deadline':
    case 'missing':
    case 'stale':
    case 'zero-tests':
    case 'skipped':
    case 'count-mismatch':
      return 'incomplete';
    default:
      return 'tool-failure';
  }
};

export const projectCommand = (spec: Declaration, capture: Capture): CommandEvidence => {
  const { stdout, stderr, exitCode } = capture;
  if (typeof spec === 'string') {
    // Preserve v0.3 command-byte semantics for explicitly trusted v0.1 shell strings.
    const output =
      Buffer.from(stdout, 'base64').toString() + Buffer.from(stderr, 'base64').toString();
    const launched = capture.termination === 'exited';
    return {
      command: spec,
      status: launched ? (exitCode === 0 ? 'passed' : 'failed') : 'tool-failure',
      exitCode: launched || exitCode === 126 || exitCode === 127 ? exitCode : null,
      outputDigest: sha256(output)
    };
  }
  const execution = assess(spec, capture);
  return {
    command: spec.id,
    status: statusFor(execution.outcome),
    exitCode,
    outputDigest: sha256(canonicalJson({ stdout, stderr })),
    execution
  };
};

const timestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const stream = (value: unknown, limit: number): value is string =>
  typeof value === 'string' &&
  value.length <= 4 * Math.ceil(limit / 3) &&
  Buffer.from(value, 'base64').toString('base64') === value;
const terminations: readonly Termination[] = [
  'exited',
  'launch-failed',
  'signalled',
  'deadline',
  'cancelled',
  'output-limit',
  'unavailable',
  'descendants',
  'cleanup-failed'
];

export const decodeCapture = (value: unknown, spec: Declaration, digest: string): Capture => {
  const limit = typeof spec === 'string' ? 10 * maxBytes : maxBytes;
  const timeout = typeof spec === 'string' ? 120_000 : spec.timeoutMs;
  requireFact(record(value), 'Missing execution capture');
  const { runId, sourceDigest, startedAt, finishedAt, durationMs, exitCode, stdout, stderr } =
    value;
  const termination = terminations.find((x) => x === value.termination);
  requireFact(
    typeof runId === 'string' && /^[0-9a-f]{32}$/.test(runId) && sourceDigest === digest,
    'Execution identity'
  );
  requireFact(
    termination !== undefined &&
      timestamp(startedAt) &&
      timestamp(finishedAt) &&
      startedAt <= finishedAt &&
      typeof durationMs === 'number' &&
      Number.isSafeInteger(durationMs) &&
      durationMs >= 0,
    'Invalid command window'
  );
  requireFact(
    exitCode === null ||
      (typeof exitCode === 'number' &&
        Number.isInteger(exitCode) &&
        exitCode >= 0 &&
        exitCode <= 255),
    'Invalid process exit'
  );
  requireFact(stream(stdout, limit) && stream(stderr, limit), 'Invalid raw command streams');
  const size = Buffer.byteLength(stdout, 'base64') + Buffer.byteLength(stderr, 'base64');
  requireFact(
    size <= limit && (termination !== 'output-limit' || size === limit),
    'Invalid capture length'
  );
  if (termination === 'exited')
    requireFact(
      exitCode !== null &&
        exitCode !== 126 &&
        exitCode !== 127 &&
        durationMs < timeout &&
        Date.parse(finishedAt) - Date.parse(startedAt) <= timeout + 1,
      'Invalid completion'
    );
  if (termination === 'launch-failed') requireFact(exitCode === 127, 'Invalid launch failure');
  if (termination === 'signalled')
    requireFact(exitCode === null || exitCode === 126, 'Invalid termination');
  return {
    runId,
    sourceDigest,
    startedAt,
    finishedAt,
    durationMs,
    exitCode,
    termination,
    stdout,
    stderr
  };
};

// Decode from raw bytes again. Never accept an asserted summary or verdict.
export const replayCommands = (
  rows: unknown,
  specs: readonly Declaration[],
  sourceDigest: string,
  mode: 'scan' | 'verify'
): readonly CommandEvidence[] => {
  requireFact(Array.isArray(rows) && rows.length === specs.length, 'Wrong execution count');
  let interrupted = mode === 'scan';
  const ids = new Set<string>();
  let end = '';
  return specs.map((spec, index) => {
    requireFact(typeof spec !== 'string', 'Expected structured command');
    const row: unknown = rows[index];
    if (interrupted) return pending(spec);
    requireFact(record(row) && record(row.execution), 'Missing command execution');
    const captured = decodeCapture(row.execution.capture, spec, sourceDigest);
    requireFact(
      !ids.has(captured.runId) && captured.startedAt >= end,
      'Duplicate or overlapping command'
    );
    ids.add(captured.runId);
    end = captured.finishedAt;
    interrupted = stopAfter(captured);
    return projectCommand(spec, captured);
  });
};

export const stopAfter = (capture: Capture): boolean =>
  [
    'deadline',
    'cancelled',
    'descendants',
    'cleanup-failed',
    'output-limit',
    'unavailable'
  ].includes(capture.termination);
