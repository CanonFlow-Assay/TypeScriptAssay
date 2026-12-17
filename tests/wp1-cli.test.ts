import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { readReceipt } from '../src/receipt.js';
import { sha256 } from '../src/canonical.js';
import { producerVersion } from '../src/version.js';

const run = (...args: string[]) =>
  spawnSync(process.execPath, [resolve('dist/src/cli.js'), ...args], {
    encoding: 'utf8',
    timeout: 30_000
  });
const policyFile = '.tsassay.json';
const success = 'node -e "process.exit(0)"';
const failure = 'node -e "process.exit(9)"';
const missing = 'wp1-unavailable-executable-79c15';
const project = (work: (root: string) => void) => {
  const root = mkdtempSync(join(tmpdir(), 'wp1 project '));
  try {
    cpSync('tests/fixtures/rules/TSA-B02/bad', root, { recursive: true });
    work(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
const configure = (
  root: string,
  commands: readonly string[],
  globs: readonly string[] = ['src/domain/**/*.ts']
) => {
  const input: unknown = JSON.parse(
    readFileSync('tests/fixtures/rules/TSA-B02/bad/.tsassay.json', 'utf8')
  );
  assert.ok(input && typeof input === 'object');
  writeFileSync(
    join(root, policyFile),
    JSON.stringify({ ...input, domainGlobs: globs, requiredCommands: commands })
  );
};
const observe = (root: string, mode: 'scan' | 'verify', expected: number, legacy = false) => {
  const dir = mkdtempSync(join(tmpdir(), 'wp1 reports '));
  try {
    const json = join(dir, 'native.json');
    const sarif = join(dir, 'report.sarif');
    const result = run(
      mode,
      root,
      '--json',
      json,
      '--sarif',
      sarif,
      '--clock',
      '2026-12-13T00:00:00.000Z',
      ...(legacy ? ['--compat', 'v0.1'] : [])
    );
    assert.equal(result.status, expected, result.stdout + result.stderr);
    const receipt = readReceipt(readFileSync(json));
    assert.equal(receipt.schemaVersion, legacy ? 'ts-assay-receipt/0.1' : 'ts-assay-receipt/0.3');
    assert.equal(receipt.toolchain.cli, producerVersion);
    assert.equal(sha256(readFileSync(sarif)), receipt.artifacts.sarifDigest);
    assert.ok(readFileSync(sarif, 'utf8').includes('"version": "' + producerVersion + '"'));
    const check = run('read', json, ...(legacy ? ['--compat', 'v0.1'] : []));
    assert.equal(check.status, expected, check.stderr);
    assert.match(check.stdout, /"complianceClaim": false/);
    return receipt;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('current and compatibility commands agree on clean scan, verify and violation', () => {
  for (const legacy of [false, true]) {
    const clean = observe('examples/clean', 'verify', 0, legacy);
    assert.equal(clean.verdict.kind, 'Pass');
    assert.equal(clean.authoritative, true);
    const scan = observe('examples/clean', 'scan', 2, legacy);
    assert.equal(scan.verdict.kind, 'Inconclusive');
    assert.equal(scan.authoritative, false);
    const fail = observe('tests/fixtures/rules/TSA-B02/bad', 'scan', 1, legacy);
    assert.equal(fail.verdict.kind, 'Fail');
    assert.equal(fail.findings.at(0)?.ruleId, 'TSA-B02');
  }
});

test('a finding and a failed command survive missing lock and incomplete scope', () =>
  project((root) => {
    configure(root, [failure], ['src/domain/**/*.ts', 'absent/**/*.ts']);
    const result = observe(root, 'verify', 1);
    assert.equal(result.verdict.kind, 'Fail');
    assert.equal(result.findings.at(0)?.ruleId, 'TSA-B02');
    assert.equal(result.scope.complete, false);
    assert.equal(result.packageLockDigest, null);
    assert.equal(result.requiredCommands.at(0)?.status, 'failed');
    assert.equal(result.authoritative, false);
  }));

test('missing command plus failure and finding yields ToolFailure with retained evidence', () =>
  project((root) => {
    configure(root, [failure, missing]);
    const result = observe(root, 'verify', 3);
    assert.equal(result.verdict.kind, 'ToolFailure');
    assert.equal(result.findings.at(0)?.ruleId, 'TSA-B02');
    assert.deepEqual(
      result.requiredCommands.map((x) => x.status),
      ['failed', 'tool-failure']
    );
    assert.equal(result.packageLockDigest, null);
    assert.equal(result.authoritative, false);
  }));

test('a failed command outranks input drift without losing the stale observation', () =>
  project((root) => {
    cpSync('package-lock.json', join(root, 'package-lock.json'));
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    configure(root, [
      "node -e \"require('node:fs').appendFileSync('package-lock.json',' '); process.exit(9)\""
    ]);
    const result = observe(root, 'verify', 1);
    assert.equal(result.verdict.kind, 'Fail');
    assert.equal(result.findings.length, 0);
    assert.equal(result.schemaVersion, 'ts-assay-receipt/0.3');
    assert.equal(result.decisionInputs.inputsFresh, false);
    assert.equal(result.requiredCommands.at(0)?.exitCode, 9);
  }));

test('empty observed scope and a verify with no declared commands are inconclusive', () =>
  project((root) => {
    cpSync('package-lock.json', join(root, 'package-lock.json'));
    configure(root, [success], ['none/**/*.ts']);
    const empty = observe(root, 'verify', 2);
    assert.equal(empty.verdict.kind, 'Inconclusive');
    assert.deepEqual(empty.scope.scannedPaths, []);
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    configure(root, []);
    const noCommands = observe(root, 'verify', 2);
    assert.equal(noCommands.verdict.kind, 'Inconclusive');
    assert.equal(noCommands.authoritative, false);
  }));

test('invalid policy and duplicate commands are rejected before any command runs', () =>
  project((root) => {
    const marker = join(root, 'ran');
    const write = "node -e \"require('node:fs').writeFileSync('ran','ran')\"";
    configure(root, [write, write]);
    assert.equal(observe(root, 'verify', 3).verdict.kind, 'ToolFailure');
    assert.equal(existsSync(marker), false);
    writeFileSync(join(root, policyFile), '{');
    assert.equal(observe(root, 'verify', 3).verdict.kind, 'ToolFailure');
  }));

test('reader rejects bad bytes without running commands or authorizing the input', () =>
  project((root) => {
    const bad = join(root, 'contradiction.json');
    writeFileSync(
      bad,
      readFileSync('tests/fixtures/wp1/verify-clean.json', 'utf8').replace(
        '"exitCode": 0',
        '"exitCode": 7'
      )
    );
    for (const args of [[bad], [join(root, 'missing.json')]]) {
      const result = run('read', ...args);
      assert.equal(result.status, 3);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /ToolFailure/);
    }
    assert.equal(run('read', bad, '--compat', 'v0.1').status, 2);
    assert.equal(run('scan', root, '--clock', 'bad').status, 3);
    assert.equal(run('verify', root, '--json', bad, '--json', bad).status, 3);
    assert.equal(run('verify', root, '--compat', 'v0.2').status, 3);
  }));

test('a missing version producer cannot turn an otherwise complete run into Pass', () =>
  project((root) => {
    cpSync('package-lock.json', join(root, 'package-lock.json'));
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    configure(root, ['true']);
    const file = join(root, 'receipt.json');
    const result = spawnSync(
      process.execPath,
      [
        resolve('dist/src/cli.js'),
        'verify',
        root,
        '--json',
        file,
        '--sarif',
        join(root, 'report.sarif')
      ],
      {
        env: { ...process.env, PATH: root },
        timeout: 30_000,
        encoding: 'utf8'
      }
    );
    assert.equal(result.status, 3, result.stdout + result.stderr);
    const receipt = readReceipt(readFileSync(file));
    assert.equal(receipt.requiredCommands.at(0)?.status, 'passed');
    assert.equal(receipt.toolchain.packageManager, 'npm unavailable');
    assert.equal(receipt.verdict.kind, 'ToolFailure');
    assert.equal(receipt.authoritative, false);
  }));

test('read rejects the WP0 analyzer verdict-only mutation without emitting a recorded Fail', () =>
  project((root) => {
    const file = 'tests/fixtures/wp1/analyzer-locked.json';
    const locked = readReceipt(readFileSync(file));
    const original = run('read', file);
    assert.equal(original.status, 3);
    assert.equal(original.stderr, '');
    assert.match(original.stdout, /"kind": "ToolFailure"/);
    const historical = run('read', 'tests/fixtures/wp1/analyzer-no-lock.json');
    assert.equal(historical.status, 2);
    assert.equal(historical.stderr, '');
    assert.match(historical.stdout, /"kind": "Inconclusive"/);
    const path = join(root, 'verdict-only-fail.json');
    const mutation = { ...locked, verdict: { kind: 'Fail', findings: locked.findings } };
    writeFileSync(path, JSON.stringify(mutation, null, 2) + '\n');
    for (const legacy of [false, true]) {
      const result = run('read', path, ...(legacy ? ['--compat', 'v0.1'] : []));
      assert.equal(result.status, legacy ? 2 : 3);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /"kind": "ToolFailure"/);
    }
  }));
