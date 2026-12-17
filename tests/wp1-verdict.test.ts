import { strict as assert } from 'node:assert';
import test from 'node:test';
import type { CommandEvidence, Finding } from '../src/model.js';
import { decide, exitCode, type DecisionEvidence } from '../src/verdict.js';

const digest = '0'.repeat(64);
const path = 'src/example.ts';
const finding: Finding = {
  ruleId: 'TSA-B02',
  severity: 'error',
  baseline: false,
  path,
  line: 1,
  column: 1,
  message: 'Explicit any is forbidden.',
  fingerprint: digest
};
const ok: CommandEvidence = {
  command: 'test',
  status: 'passed',
  exitCode: 0,
  outputDigest: digest
};
const clean: DecisionEvidence = {
  mode: 'verify',
  packageLockDigest: digest,
  requiredCommands: [ok],
  findings: [],
  decisionInputs: { expectedCommands: ['test'], inputsFresh: true, toolFailures: [] },
  projectConfig: {
    chain: [{ path: 'tsconfig.json', digest }],
    effectiveCompilerOptionsDigest: digest,
    complete: true
  },
  scope: {
    complete: true,
    scannedPaths: [path],
    domainPaths: [path],
    boundaryPaths: [],
    excludedPaths: [],
    unloadedPaths: [],
    unmatchedGlobs: []
  }
};

test('every combination of tool failure, observation failure and incomplete evidence has one outcome', () => {
  for (const tool of [false, true])
    for (const blocked of [false, true])
      for (const failed of [false, true])
        for (const stale of [false, true])
          for (const noLock of [false, true])
            for (const partial of [false, true]) {
              const result = decide({
                ...clean,
                scope: { ...clean.scope, complete: !partial },
                packageLockDigest: noLock ? null : digest,
                decisionInputs: {
                  ...clean.decisionInputs,
                  toolFailures: tool ? ['analyzer failed'] : [],
                  inputsFresh: !stale
                },
                findings: blocked ? [finding] : [],
                requiredCommands: failed ? [{ ...ok, status: 'failed', exitCode: 9 }] : [ok]
              });
              const expected = tool
                ? 'ToolFailure'
                : blocked || failed
                  ? 'Fail'
                  : stale || noLock || partial
                    ? 'Inconclusive'
                    : 'Pass';
              assert.equal(result.verdict.kind, expected);
              assert.equal(result.authoritative, expected === 'Pass');
              assert.equal(
                exitCode(expected),
                ['Pass', 'Fail', 'Inconclusive', 'ToolFailure'].indexOf(expected)
              );
              assert.equal(exitCode(expected, true), Math.min(exitCode(expected), 2));
              assert.equal(
                result.limitations.length,
                [tool, blocked, failed, stale, noLock, partial].filter(Boolean).length
              );
            }
});

test('contradictory, duplicated or missing command rows cannot authorize verification', () => {
  for (const rows of [
    [],
    [ok, ok],
    [{ ...ok, exitCode: 1 }],
    [{ ...ok, command: 'different' }],
    [{ ...ok, outputDigest: null }]
  ]) {
    assert.equal(decide({ ...clean, requiredCommands: rows }).verdict.kind, 'ToolFailure');
  }
  assert.equal(decide({ ...clean, mode: 'scan' }).verdict.kind, 'ToolFailure');
  assert.equal(
    decide({
      ...clean,
      requiredCommands: [],
      decisionInputs: { ...clean.decisionInputs, expectedCommands: [] }
    }).verdict.kind,
    'Inconclusive'
  );
  assert.equal(
    decide({
      ...clean,
      scope: { ...clean.scope, scannedPaths: [], domainPaths: [], complete: false }
    }).verdict.kind,
    'Inconclusive'
  );
});

test('command launch failure outranks retained findings and unavailable evidence', () => {
  const unavailable: CommandEvidence = { ...ok, status: 'tool-failure', exitCode: 127 };
  const decision = decide({
    ...clean,
    findings: [finding],
    packageLockDigest: null,
    requiredCommands: [unavailable]
  });
  assert.equal(decision.verdict.kind, 'ToolFailure');
  assert.equal(decision.limitations.length, 3);
  assert.equal(
    decide({ ...clean, findings: [{ ...finding, baseline: true }] }).verdict.kind,
    'Pass'
  );
  const pending: CommandEvidence = { ...ok, status: 'not-run', exitCode: null, outputDigest: null };
  assert.equal(decide({ ...clean, requiredCommands: [pending] }).verdict.kind, 'Inconclusive');
  assert.equal(
    decide({ ...clean, requiredCommands: [pending], findings: [finding] }).verdict.kind,
    'Fail'
  );
});
