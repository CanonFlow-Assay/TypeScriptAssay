import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canonicalJson, sha256 } from '../src/canonical.js';
import { evaluate, toSarif, toolFailureEvaluation } from '../src/evidence.js';
import { legacyReceipt } from '../src/verdict.js';
import { loadPolicy } from '../src/policy.js';
import { readReceipt } from '../src/receipt.js';

const clock = '2026-12-13T00:00:00.000Z';
const fixture = (name: string) => readFileSync('tests/fixtures/wp1/' + name + '.json', 'utf8');
const pass = evaluate(loadPolicy('examples/clean'), 'verify', clock).receipt;
const legacy = (receipt: ReturnType<typeof evaluate>['receipt']) =>
  legacyReceipt(
    receipt,
    sha256(canonicalJson(toSarif('', receipt.findings, receipt.toolchain.cli)))
  );
const reject = (value: unknown) => assert.throws(() => readReceipt(JSON.stringify(value)));

test('historical and current receipts round trip without filling absent fields', () => {
  for (const name of ['scan-bad', 'scan-clean', 'verify-clean', 'tool-failure']) {
    const raw = fixture(name);
    const recorded = readReceipt(raw);
    assert.equal(recorded.schemaVersion, 'ts-assay-receipt/0.1');
    assert.equal(canonicalJson(recorded), raw);
  }
  const m1 = readFileSync('docs/evidence/m1-octokit-graphqljs/receipt.json');
  const old = readReceipt(m1);
  assert.equal(old.projectConfig, undefined);
  assert.equal(canonicalJson(old), m1.toString());
  for (const current of [pass, toolFailureEvaluation('verify', 'unavailable', clock).receipt]) {
    for (const receipt of [current, legacy(current)]) {
      assert.deepEqual(readReceipt(canonicalJson(receipt)), receipt);
    }
  }
});

test('malformed bytes, trailing data and duplicate keys at any depth fail closed', () => {
  const raw = canonicalJson(pass);
  for (const bad of [
    '',
    raw + '{}',
    raw.slice(0, -1) + ' false',
    '[]',
    'null',
    Buffer.from([0xc3, 0x28]),
    Buffer.concat([Buffer.from('{"x":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}')])
  ])
    assert.throws(() => readReceipt(bad));
  for (const bad of [
    raw.replace('"authoritative": true', '"authoritative": false, "authoritative": true'),
    raw.replace('"kind": "Pass"', '"kind":"Fail","\\u006bind":"Pass"'),
    raw.replace('"exitCode": 0', '"exitCode": 1,"exitCode": 0')
  ])
    assert.throws(() => readReceipt(bad), /duplicate member/);
});

test('closed receipt shapes reject absent, extra, malformed and contradictory evidence', () => {
  for (const key of Object.keys(pass))
    reject(Object.fromEntries(Object.entries(pass).filter(([k]) => k !== key)));
  const cmd = pass.requiredCommands.at(0);
  assert.ok(cmd);
  for (const change of [
    { unknown: true },
    { schemaVersion: 'ts-assay-receipt/1.0' },
    { mode: 'other' },
    { generatedAt: 'invalid' },
    { authoritative: false },
    { authorityLimitations: [] },
    {
      authorityLimitations: [
        ...pass.authorityLimitations,
        'Blocking static-policy findings were observed.'
      ]
    },
    { verdict: { kind: 'Pass', reason: 'extra' } },
    { verdict: { kind: 'Fail', findings: [] } },
    { verdict: { kind: 'Inconclusive', reason: 'invented' }, authoritative: false },
    { projectConfig: { ...pass.projectConfig, chain: [] } },
    {
      projectConfig: {
        ...pass.projectConfig,
        chain: [...pass.projectConfig.chain, ...pass.projectConfig.chain]
      }
    },
    { toolchain: { ...pass.toolchain, cli: '0.1.0' } },
    { packageLockDigest: null },
    { candidate: { ...pass.candidate, sourceContentDigest: null } },
    { findingsDigest: '0'.repeat(64) },
    { artifacts: { sarifDigest: '1'.repeat(64) } },
    { policy: { ...pass.policy, digest: 'invalid' } },
    { requiredCommands: [] },
    { requiredCommands: [cmd, cmd] },
    { requiredCommands: [{ ...cmd, command: 'wrong' }] },
    { requiredCommands: [{ ...cmd, exitCode: 9 }] },
    { requiredCommands: [{ ...cmd, outputDigest: null }] },
    { requiredCommands: [{ ...cmd, status: 'failed', exitCode: 1 }] },
    { decisionInputs: { ...pass.decisionInputs, inputsFresh: false } },
    { decisionInputs: { ...pass.decisionInputs, toolFailures: ['unavailable'] } },
    { scope: { ...pass.scope, scannedPaths: [], domainPaths: [], boundaryPaths: [] } },
    { scope: { ...pass.scope, complete: false } },
    { scope: { ...pass.scope, excludedPaths: pass.scope.scannedPaths } },
    { scope: { ...pass.scope, unloadedPaths: pass.scope.scannedPaths } },
    { scope: { ...pass.scope, boundaryPaths: pass.scope.domainPaths } }
  ])
    reject({ ...pass, ...change });
});

test('legacy mode rejects forged Pass, duplicate findings, conflicting blockers and command claims', () => {
  const bad = readReceipt(fixture('scan-bad'));
  reject({ ...bad, verdict: { kind: 'Pass' }, authoritative: false });
  reject({ ...bad, verdict: { kind: 'Fail', findings: [] } });
  reject({ ...bad, findings: [...bad.findings, ...bad.findings] });
  reject({ ...bad, requiredCommands: pass.requiredCommands });
  reject({ ...legacy(pass), projectConfig: undefined });
  reject({
    ...legacy(pass),
    authorityLimitations: [...pass.authorityLimitations, 'Required command failed: test']
  });
  const incomplete = readReceipt(fixture('scan-clean'));
  reject({ ...incomplete, verdict: { kind: 'Inconclusive', reason: 'invented' } });
  reject({ ...readReceipt(fixture('tool-failure')), verdict: incomplete.verdict });
  reject({
    ...legacy(pass),
    requiredCommands: [...pass.requiredCommands, ...pass.requiredCommands]
  });
});

test('WP0 analyzer failure outranks a blocker except for the historical missing-lock verdict', () => {
  const locked = readReceipt(fixture('analyzer-locked'));
  const unlocked = readReceipt(fixture('analyzer-no-lock'));
  for (const receipt of [locked, unlocked]) {
    assert.equal(receipt.schemaVersion, 'ts-assay-receipt/0.1');
    assert.equal(receipt.toolchain.cli, '0.1.0');
    assert.equal(receipt.projectConfig?.complete, true);
    assert.equal(receipt.requiredCommands.at(0)?.status, 'passed');
    assert.equal(receipt.findings.at(0)?.ruleId, 'TSA-B02');
    assert.ok(
      receipt.authorityLimitations.some((s) => /^Analyzer\/project failure: .*TS2688/.test(s))
    );
  }
  assert.ok(locked.packageLockDigest);
  assert.equal(locked.verdict.kind, 'ToolFailure');
  assert.equal(unlocked.packageLockDigest, null);
  assert.equal(unlocked.verdict.kind, 'Inconclusive');
  assert.equal(canonicalJson(locked), fixture('analyzer-locked'));
  assert.equal(canonicalJson(unlocked), fixture('analyzer-no-lock'));
  reject({ ...locked, verdict: { kind: 'Fail', findings: locked.findings } });
  reject({ ...locked, verdict: unlocked.verdict });
  reject({ ...locked, verdict: { kind: 'ToolFailure', error: 'TS2688' } });
  const errors = ['first diagnostic', 'second diagnostic'];
  const combined = {
    ...locked,
    authorityLimitations: errors.map((error) => 'Analyzer/project failure: ' + error),
    verdict: { kind: 'ToolFailure', error: errors.join('; ') }
  };
  assert.deepEqual(readReceipt(canonicalJson(combined)), combined);
  reject({ ...combined, verdict: { kind: 'ToolFailure', error: errors[0] } });
  reject({ ...unlocked, verdict: { kind: 'Fail', findings: unlocked.findings } });
});
