import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { readReceipt } from '../dist/src/receipt.js';
import { sha256 } from '../dist/src/canonical.js';

const dir = process.argv[2];
assert.ok(dir);
const manifestOnly = process.argv[3] === '--manifest-only';
const bytes = (name) => readFileSync(join(dir, name));
const json = (name) => JSON.parse(bytes(name));
const walk = (directory) => {
  const files = [];
  const links = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      const evidencePath = relative(dir, path);
      assert.ok(
        evidencePath === 'wp3' || evidencePath.startsWith('wp3' + sep),
        `WP4 evidence must not contain links: ${evidencePath}`
      );
      links.push({ path: evidencePath, target: readlinkSync(path) });
    } else if (entry.isDirectory()) {
      const nested = walk(path);
      files.push(...nested.files);
      links.push(...nested.links);
    } else if (entry.isFile()) files.push(path);
  }
  return { files, links };
};
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const readManifest = (path) => {
  const entries = new Map();
  for (const line of readFileSync(path, 'utf8').trim().split('\n')) {
    assert.match(line, /^[a-f0-9]{64}  (?:\.\/)?[^/]/, `malformed manifest row in ${path}`);
    const hash = line.slice(0, 64);
    const rawName = line.slice(66);
    const name = rawName.startsWith('./') ? rawName.slice(2) : rawName;
    const normalized = normalize(name);
    assert.equal(normalized, name, `non-canonical manifest path: ${rawName}`);
    assert.equal(isAbsolute(name), false, `absolute manifest path: ${rawName}`);
    assert.ok(name !== '..' && !name.startsWith('..' + sep), `escaping manifest path: ${rawName}`);
    const canonical = './' + normalized;
    const target = resolve(dirname(path), normalized);
    assert.equal(
      lstatSync(target).isFile(),
      true,
      `manifest target is not a regular file: ${rawName}`
    );
    assert.equal(digest(target), hash, `manifest digest mismatch: ${target}`);
    assert.equal(entries.has(canonical), false, `duplicate manifest row: ${canonical}`);
    entries.set(canonical, hash);
  }
  return entries;
};
const validateManifests = () => {
  const outerPath = join(dir, 'manifest.sha256');
  const inventory = walk(dir);
  const files = inventory.files;
  const outer = readManifest(outerPath);
  const nested = files.filter((path) => basename(path) === 'manifest.sha256' && path !== outerPath);
  assert.ok(nested.length >= 4, 'all nested qualification manifests must be present');
  for (const path of nested) {
    const name = './' + relative(dir, path);
    assert.equal(outer.get(name), digest(path), `outer manifest must bind ${name}`);
  }
  for (const name of [
    'wp3/manifest.sha256',
    'wp3/wp2/manifest.sha256',
    'wp3/wp2/wp1/manifest.sha256',
    'wp3/wp2/wp1/wp0/manifest.sha256'
  ])
    readManifest(join(dir, name));
  const expected = new Set(
    files.filter((path) => path !== outerPath).map((path) => './' + relative(dir, path))
  );
  assert.deepEqual(new Set(outer.keys()), expected, 'outer manifest must bind every evidence file');
  console.log(
    JSON.stringify({
      kind: 'WP4Manifests',
      nested: nested.length,
      files: expected.size,
      links: inventory.links.length
    })
  );
};
if (manifestOnly) {
  validateManifests();
  process.exit(0);
}

const receipt = (name, expected) => {
  const doc = readReceipt(bytes(name + '.json'));
  assert.equal(doc.verdict.kind, expected, name);
  assert.equal(doc.authoritative, expected === 'Pass');
  assert.equal(doc.artifacts.sarifDigest, sha256(bytes(name + '.sarif')));
  return doc;
};
const sites = (doc) =>
  doc.findings.map((finding) => [
    finding.path,
    finding.line,
    finding.column,
    finding.severity,
    finding.ruleId,
    finding.message,
    finding.fingerprint
  ]);

const wp3 = receipt('wp3/verified', 'Pass');
const wp2 = receipt('wp3/wp2/scope', 'Pass');
const wp1 = receipt('wp3/wp2/wp1/scope', 'Pass');
assert.equal(wp3.findings.length, 6);
assert.equal(wp2.findings.length, 6);
assert.equal(wp1.findings.length, 16);
assert.equal(receipt('wp3/wp2/violation', 'Fail').findings.length, 1);

const candidate = receipt('verified', 'Pass');
const estate = receipt('estate', 'Pass');
assert.equal(candidate.schemaVersion, 'ts-assay-receipt/0.4');
assert.deepEqual(sites(candidate), sites(wp3));
assert.deepEqual(sites(candidate), sites(estate));
assert.equal(candidate.findings.length, 6);
const retainedSiteKeys = new Set(sites(wp3).map((site) => JSON.stringify(site)));
const added = sites(candidate).filter((site) => !retainedSiteKeys.has(JSON.stringify(site)));
assert.equal(added.length, 0);

const policy = JSON.parse(readFileSync('eng/wp4.tsassay.json', 'utf8'));
const paths = [...policy.domainGlobs, ...policy.boundaryGlobs].sort();
assert.equal(paths.length, 27);
for (const doc of [candidate, estate]) {
  assert.deepEqual([...doc.scope.scannedPaths].sort(), paths);
  assert.ok(
    doc.requiredCommands.every((command) => command.status === 'passed' && command.exitCode === 0)
  );
}
assert.deepEqual(
  candidate.requiredCommands.map((command) => command.command),
  ['compiler', 'build', 'wp4']
);
assert.deepEqual(estate.requiredCommands.map((command) => command.command).sort(), [
  'node --test --test-reporter=tap dist/tests/wp4-rules.test.js',
  'npm run typecheck'
]);
for (const command of candidate.requiredCommands) {
  const { capture, report } = command.execution;
  assert.equal(capture.termination, 'exited');
  assert.equal(capture.sourceDigest, candidate.identity.sourceDigest);
  for (const stream of ['stdout', 'stderr'])
    writeFileSync(
      join(dir, command.command + '.' + stream),
      Buffer.from(capture[stream], 'base64')
    );
  if (command.command === 'wp4') {
    assert.equal(report.tests.length, 17);
    assert.equal(report.passed, 17);
    assert.equal(report.failed + report.skipped, 0);
    assert.equal(report.runId, capture.runId);
  }
}
assert.equal(json('doctor.log').commandMode, 'structured');
assert.equal(json('readback.log').recordedAuthoritative, true);

const expectations = JSON.parse(readFileSync('tests/fixtures/wp4/expectations.json', 'utf8'));
let findings = 0;
for (const name of ['qualification', 'fulfillment', 'registry']) {
  const first = receipt('first-' + name, 'Fail');
  const second = receipt('second-' + name, 'Fail');
  assert.deepEqual(first.findings, expectations.projects[name].findings);
  assert.deepEqual(second.findings, expectations.projects[name].findings);
  assert.equal(first.identity.sourceDigest, second.identity.sourceDigest);
  assert.deepEqual(bytes('first-' + name + '.json'), bytes('second-' + name + '.json'));
  assert.deepEqual(bytes('first-' + name + '.sarif'), bytes('second-' + name + '.sarif'));
  findings += first.findings.length;
}
assert.equal(findings, 51);

const mutations = json('mutations/mutations.json');
assert.equal(mutations.schemaVersion, 'ts-assay-wp4-mutations/0.2');
assert.equal(mutations.analyzerDigest, sha256(readFileSync('src/analyzer.ts')));
assert.equal(mutations.corpusDigest, sha256(readFileSync('tests/fixtures/wp4/expectations.json')));
assert.equal(mutations.packageLockDigest, sha256(readFileSync('package-lock.json')));
assert.equal(mutations.typescriptVersion, '5.7.3');
assert.equal(mutations.mutations.length, 15);
assert.equal(mutations.killed, 15);
assert.equal(mutations.survived, 0);
assert.equal(mutations.invalid, 0);
assert.equal(new Set(mutations.mutations.map((mutation) => mutation.id)).size, 15);
const baseline = json('mutations/baseline/observation.json');
assert.equal(baseline.schemaVersion, 'ts-assay-wp4-observations/0.1');
assert.deepEqual(baseline.projects, expectations.projects);
const implicitDiagnostics = {
  qualification: ["src/domain/b02.ts: TS7006 Parameter 'value' implicitly has an 'any' type."],
  fulfillment: ["src/core/policy.ts: TS7006 Parameter 'payload' implicitly has an 'any' type."],
  registry: []
};
for (const mutation of mutations.mutations) {
  assert.equal(mutation.status, 'killed');
  assert.equal(mutation.reason, 'exact intended semantic delta');
  assert.equal(mutation.execution.exit, 0);
  assert.equal(mutation.execution.signal, null);
  assert.equal(mutation.execution.parseError, null);
  assert.notEqual(mutation.beforeDigest, mutation.afterDigest);
  assert.notEqual(mutation.emittedBeforeDigest, mutation.emittedAfterDigest);
  assert.ok(mutation.line > 0);
  const actual = json(`mutations/${mutation.id}/observation.json`);
  const recordedExpected = json(`mutations/${mutation.id}/expected-observation.json`);
  const expectedProjects = {};
  let removedCount = 0;
  for (const name of ['qualification', 'fulfillment', 'registry']) {
    const original = baseline.projects[name];
    const removed = mutation.expectedRemoved[name];
    removedCount += removed.length;
    const originalIds = new Set(original.findings.map((finding) => JSON.stringify(finding)));
    const removedIds = new Set();
    for (const finding of removed) {
      assert.equal(finding.ruleId, mutation.ruleId);
      assert.ok(originalIds.has(JSON.stringify(finding)), 'removed finding must exist in baseline');
      assert.equal(removedIds.has(JSON.stringify(finding)), false, 'duplicate removed finding');
      removedIds.add(JSON.stringify(finding));
    }
    const implicit = mutation.id === 'TSA-B02-implicit-any' && removed.length > 0;
    expectedProjects[name] = {
      verdict: implicit ? 'ToolFailure' : original.verdict,
      toolFailures: implicit ? implicitDiagnostics[name] : original.toolFailures,
      findings: original.findings.filter((finding) => !removedIds.has(JSON.stringify(finding)))
    };
    if (mutation.id === 'TSA-B02-implicit-any')
      assert.deepEqual(actual.projects[name].toolFailures, implicitDiagnostics[name]);
  }
  assert.ok(removedCount > 0);
  assert.deepEqual(actual.projects, expectedProjects, `${mutation.id} exact semantic delta`);
  assert.deepEqual(recordedExpected.projects, expectedProjects);
}
assert.deepEqual(mutations.controls, [
  { id: 'unchanged', expected: 'survived', observed: 'survived' },
  { id: 'missing-modules', expected: 'invalid', observed: 'invalid' }
]);
assert.deepEqual(json('mutations/controls/unchanged/observation.json'), baseline);
const missingModules = bytes('mutations/controls/missing-modules/stderr.log').toString();
assert.match(missingModules, /ERR_MODULE_NOT_FOUND/);
assert.match(missingModules, /typescript/);
for (const path of walk(join(dir, 'mutations')).files) {
  assert.equal(basename(path) === 'package.json', false, 'staged scanner files are not evidence');
}
assert.equal(
  readdirSync(join(dir, 'mutations'), { withFileTypes: true }).some(
    (entry) => entry.name === 'node_modules' || entry.isSymbolicLink()
  ),
  false
);

const identity = bytes('identity.log').toString().trim().split(' ');
const reconstruction = Object.fromEntries(
  bytes('reconstruction.txt')
    .toString()
    .trim()
    .split('\n')
    .map((line) => line.split('='))
);
assert.equal(reconstruction.head, identity[0]);
assert.equal(reconstruction.tree, identity[1]);
assert.equal(reconstruction.reconstructed, identity[1]);
assert.equal(reconstruction.base, '342f0df3260a979d028ea527bbd233251bfd378a');
assert.ok(bytes('binary-patch.patch').length > 0);
const commands = bytes('commands.tsv')
  .toString()
  .trim()
  .split('\n')
  .map((line) => line.split('\t'));
assert.ok(commands.every(([, expected, actual]) => expected === actual));
assert.equal(commands.filter(([name]) => name.startsWith('stable-')).length, 6);
for (const required of ['original-99', 'original-99-tap', 'combined-116', 'combined-116-tap'])
  assert.ok(
    commands.some(([name]) => name === required),
    `${required} must execute separately`
  );

const inventory = walk(dir);
writeFileSync(join(dir, 'links.json'), JSON.stringify(inventory.links, null, 2) + '\n');

console.log(
  JSON.stringify({
    retainedTests: 129,
    wp4Tests: 17,
    distinctTests: 146,
    originalCombined: 99,
    combined: 116,
    wp0Controls: 15,
    lifecycleControls: 25,
    reviewHarnesses: 9,
    findings,
    mutations: { killed: 15, survived: 0, invalid: 0, controls: 2 },
    retainedWarnings: { wp1: 16, wp2: 6, wp4: 6 },
    addedWarnings: added,
    tree: reconstruction.tree
  })
);
