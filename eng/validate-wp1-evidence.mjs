import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { legacyReceipt } from '../dist/src/verdict.js';
import { readReceipt } from '../dist/src/receipt.js';

const output = process.argv[2];
const bytes = (name) => readFileSync(join(output, name));
const json = (name) => JSON.parse(bytes(name).toString('utf8'));
const hash = (data) => createHash('sha256').update(data).digest('hex');
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
assert.equal(bytes('version.log').toString().trim(), version);
assert.equal(json('scope-doctor.log').toolchain.cli, version);
const expected = [
  ['pending', 'Inconclusive', 'clean-scan-a'],
  ['repeat', 'Inconclusive', 'clean-scan-b'],
  ['verified', 'Pass', 'clean-verify'],
  ['violation', 'Fail', 'violating-scan'],
  ['broken', 'ToolFailure'],
  ['scope', 'Pass']
];

for (const [name, kind, legacy] of expected) {
  const receipt = readReceipt(bytes(name + '.json'));
  const summary = json('read-' + name + '.log');
  const sarif = bytes(name + '.sarif');
  assert.equal(receipt.schemaVersion, 'ts-assay-receipt/0.3');
  assert.equal(receipt.verdict.kind, kind);
  assert.equal(receipt.authoritative, kind === 'Pass');
  assert.equal(receipt.toolchain.cli, version);
  assert.equal(receipt.artifacts.sarifDigest, hash(sarif));
  assert.equal(JSON.parse(sarif.toString()).runs[0].tool.driver.version, version);
  assert.deepEqual(summary.verdict, receipt.verdict);
  assert.equal(summary.recordedAuthoritative, receipt.authoritative);
  assert.equal(summary.complianceClaim, false);
  if (legacy) {
    const old = readReceipt(bytes('wp0/' + legacy + '.json'));
    assert.equal(old.schemaVersion, 'ts-assay-receipt/0.1');
    assert.deepEqual(
      old,
      legacyReceipt(receipt, old.artifacts.sarifDigest, {
        sourceContentDigest: old.candidate.sourceContentDigest,
        policyDigest: old.policy.digest,
        effectiveCompilerOptionsDigest: old.projectConfig.effectiveCompilerOptionsDigest
      })
    );
  }
  if (name === 'scope') {
    const expectedPaths = bytes('scope.sha256')
      .toString()
      .trim()
      .split('\n')
      .map((line) => line.slice(66))
      .filter((path) => path.endsWith('.ts'));
    assert.equal(expectedPaths.length, 13);
    assert.deepEqual([...receipt.scope.scannedPaths].sort(), expectedPaths.sort());
    assert.deepEqual(
      receipt.requiredCommands.map((c) => c.command),
      ['npm run test:wp1', 'npm run typecheck']
    );
    assert.ok(receipt.requiredCommands.every((c) => c.status === 'passed' && c.exitCode === 0));
    assert.equal(receipt.findings.length, 16);
    for (const finding of receipt.findings) {
      assert.equal(finding.ruleId, 'TSA-B03');
      assert.equal(finding.severity, 'warning');
      assert.ok(['src/policy.ts', 'tests/assay.test.ts'].includes(finding.path));
    }
  }
  console.log(name, kind, receipt.scope.scannedPaths.length, receipt.findings.length, hash(sarif));
}
