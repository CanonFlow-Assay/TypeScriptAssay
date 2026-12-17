import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const cli = (...args: string[]) =>
  spawnSync(process.execPath, [resolve('dist/src/cli.js'), ...args], {
    encoding: 'utf8',
    timeout: 30_000
  });

test('the CLI uses the package version', () => {
  const manifest: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.ok(manifest && typeof manifest === 'object' && 'version' in manifest);
  const version = cli('--version');
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), manifest.version);
  assert.equal(cli('--help').stdout.split('\n')[0], 'ts-assay ' + version.stdout.trim());
});

test('producer failure has a distinct exit, with explicit WP0 compatibility', () => {
  const root = mkdtempSync(join(tmpdir(), 'wp1-failure-'));
  try {
    for (const legacy of [false, true]) {
      const path = join(root, legacy ? 'old' : 'current');
      const result = cli(
        'scan',
        join(root, 'missing'),
        '--json',
        path + '.json',
        '--sarif',
        path + '.sarif',
        ...(legacy ? ['--compat', 'v0.1'] : [])
      );
      assert.equal(result.status, legacy ? 2 : 3, result.stderr);
      assert.match(result.stdout, /verdict: ToolFailure/);
      assert.match(readFileSync(path + '.json', 'utf8'), /"authoritative": false/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('read reports recorded decisions for all WP0 fixtures without granting authority', () => {
  for (const [name, status] of [
    ['verify-clean', 0],
    ['scan-bad', 1],
    ['scan-clean', 2],
    ['tool-failure', 3]
  ]) {
    const input = 'tests/fixtures/wp1/' + String(name) + '.json';
    const result = cli('read', input);
    assert.equal(result.status, status, result.stderr);
    assert.match(result.stdout, /"complianceClaim": false/);
  }
});
