import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readReceipt } from '../dist/src/receipt.js';
import { sha256 } from '../dist/src/canonical.js';

const dir = process.argv[2];
assert.ok(dir);
const bytes = (name) => readFileSync(join(dir, name));
const json = (name) => JSON.parse(bytes(name));
const receipt = (name, expected) => {
  const doc = readReceipt(bytes(name + '.json'));
  assert.equal(doc.verdict.kind, expected, name);
  assert.equal(doc.authoritative, expected === 'Pass');
  assert.equal(doc.artifacts.sarifDigest, sha256(bytes(name + '.sarif')));
  return doc;
};
const policy = JSON.parse(readFileSync('eng/wp3.tsassay.json', 'utf8'));
const paths = [...policy.domainGlobs, ...policy.boundaryGlobs].sort();
assert.equal(paths.length, 26);
const sites = (r) => r.findings.map((f) => [f.path, f.line, f.column, f.severity, f.ruleId]);
const old = receipt('wp2/scope', 'Pass');
assert.equal(old.findings.length, 6);
assert.equal(receipt('wp2/wp1/scope', 'Pass').findings.length, 16);
for (const [path, n] of [
  ['wp2', 40],
  ['wp2/wp1', 30],
  ['wp2/wp1/wp0', 27]
]) {
  const commands = bytes(path + '/commands.tsv')
    .toString()
    .trim()
    .split('\n')
    .map((line) => line.split('\t'));
  assert.equal(commands.length, n);
  assert.ok(commands.every(([, expected, actual]) => actual === expected));
  if (n === 40) assert.equal(commands.filter(([name]) => name.startsWith('review-')).length, 9);
}
assert.equal(json('doctor.log').commandMode, 'structured');
const candidate = receipt('verified', 'Pass');
const estate = receipt('estate', 'Pass');
for (const doc of [candidate, estate]) {
  assert.deepEqual([...doc.scope.scannedPaths].sort(), paths);
  assert.deepEqual(sites(doc), sites(old));
  assert.ok(doc.requiredCommands.every((x) => x.status === 'passed' && x.exitCode === 0));
  assert.deepEqual(
    doc.requiredCommands.map((x) => x.command),
    doc === candidate
      ? ['compiler', 'build', 'wp3']
      : ['node --test --test-reporter=tap dist/tests/wp3*.test.js', 'npm run typecheck']
  );
}
assert.equal(candidate.schemaVersion, 'ts-assay-receipt/0.4');
assert.equal(candidate.identity.policy.raw, readFileSync('eng/wp3.tsassay.json', 'utf8'));
assert.equal(
  candidate.identity.sourceDigest,
  receipt('scan', 'Inconclusive').identity.sourceDigest
);
assert.equal(json('readback.log').recordedAuthoritative, true);
for (const row of candidate.requiredCommands) {
  const { capture, report } = row.execution;
  assert.equal(capture.termination, 'exited');
  assert.equal(capture.sourceDigest, candidate.identity.sourceDigest);
  for (const stream of ['stdout', 'stderr'])
    writeFileSync(join(dir, row.command + '.' + stream), Buffer.from(capture[stream], 'base64'));
  if (row.command === 'wp3') {
    assert.equal(report.tests.length, 20);
    assert.equal(report.passed, 20);
    assert.equal(report.failed + report.skipped, 0);
    assert.equal(report.runId, capture.runId);
  }
}
const traces = readdirSync(join(dir, 'controls'));
assert.equal(traces.length, 1);
const base = join('controls', traces[0]);
const expected = {
  pass: 'Pass',
  scan: 'Inconclusive',
  gaps: 'Inconclusive',
  broken: 'ToolFailure',
  failure: 'Fail',
  drift: 'Inconclusive',
  timeout: 'Inconclusive',
  SIGINT: 'Inconclusive',
  SIGTERM: 'Inconclusive'
};
for (const [label, kind] of Object.entries(expected)) {
  const name = join(base, label);
  const doc = receipt(name, kind);
  assert.equal(doc.identity.policy.raw, bytes(name + '.policy.json').toString());
  if (label.startsWith('SIG')) {
    const run = json(name + '.command.json');
    assert.equal(run.exit, 2);
    assert.deepEqual(run.gone, [true, true]);
    assert.equal(doc.requiredCommands[1].execution.outcome, 'cancelled');
    assert.equal(json(name + '.read.stdout').recordedAuthoritative, false);
  }
}
console.log(
  JSON.stringify({
    retained: 109,
    tests: 20,
    controls: Object.keys(expected),
    scope: paths.length,
    warnings: sites(candidate)
  })
);
