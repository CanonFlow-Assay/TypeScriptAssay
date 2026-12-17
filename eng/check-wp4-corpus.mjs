import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dist = resolve(process.argv[2] ?? 'dist');
const observeOnly = process.argv[3] === '--observe';
if (process.argv.length > (observeOnly ? 4 : 3))
  throw new Error('Usage: node eng/check-wp4-corpus.mjs [dist] [--observe]');
const { evaluate } = await import(pathToFileURL(resolve(dist, 'src/evidence.js')));
const { loadPolicy } = await import(pathToFileURL(resolve(dist, 'src/policy.js')));
const { canonicalJson } = await import(pathToFileURL(resolve(dist, 'src/canonical.js')));
const fixtureRoot = resolve('tests/fixtures/wp4');
const expectations = JSON.parse(readFileSync(resolve(fixtureRoot, 'expectations.json'), 'utf8'));
const clock = '2026-12-13T00:00:00.000Z';
const projects = {};
const summary = {};

for (const name of ['qualification', 'fulfillment', 'registry']) {
  const root =
    name === 'qualification' ? resolve(fixtureRoot, name) : resolve(fixtureRoot, 'heldout', name);
  const receipt = evaluate(loadPolicy(root), 'scan', clock).receipt;
  const actual = {
    verdict: receipt.verdict.kind,
    toolFailures: receipt.decisionInputs.toolFailures,
    findings: receipt.findings
  };
  projects[name] = actual;
  if (!observeOnly) {
    const expected = expectations.projects[name];
    assert.equal(actual.verdict, expected.verdict, `${name} verdict`);
    assert.deepEqual(actual.toolFailures, expected.toolFailures, `${name} failures`);
    assert.deepEqual(actual.findings, expected.findings, `${name} findings`);
  }
  summary[name] = {
    verdict: actual.verdict,
    findings: actual.findings.length,
    sourceDigest: receipt.identity.sourceDigest,
    sarifDigest: receipt.artifacts.sarifDigest
  };
}

if (observeOnly)
  process.stdout.write(
    canonicalJson({ schemaVersion: 'ts-assay-wp4-observations/0.1', projects }) + '\n'
  );
else process.stdout.write(canonicalJson({ kind: 'WP4Corpus', ...summary }) + '\n');
