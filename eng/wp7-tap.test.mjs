import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(import.meta.url);
const id = 'a'.repeat(32);
const digest = 'b'.repeat(64);
const run = (reporter, env) =>
  spawnSync(process.execPath, ['--test', '--test-reporter=' + reporter, basename(path)], {
    env: { ...process.env, ...env, WP7_TAP_CHILD: '1', NODE_TEST_CONTEXT: undefined },
    cwd: dirname(path),
    encoding: 'utf8',
    timeout: 10000
  });
if (process.env.WP7_TAP_CHILD === '1') {
  test('passes', () => assert.equal(1, 1));
  test.skip('stays skipped', () => {});
  test('fails', () => assert.fail('retain this failure'));
} else {
  test('live TAP retains a real failure, a skipped test and all totals', () => {
    const result = run('./wp7-tap.mjs', { TS_ASSAY_RUN_ID: id, TS_ASSAY_SOURCE_DIGEST: digest });
    assert.equal(result.status, 1);
    assert.ok(result.stdout.startsWith('TAP version 13\n# ts-assay ' + id + ' ' + digest + '\n'));
    assert.match(result.stdout, /^not ok 3 - fails$/m);
    assert.match(
      result.stdout,
      /^# tests 3\n# suites 0\n# pass 1\n# fail 1\n# cancelled 0\n# skipped 1$/m
    );
  });
  test('invalid binding cannot emit a TAP marker', () => {
    const result = run('./wp7-tap.mjs', {
      TS_ASSAY_RUN_ID: 'invalid',
      TS_ASSAY_SOURCE_DIGEST: digest
    });
    assert.equal(result.signal, null);
    assert.ok(Number.isInteger(result.status) && result.status > 0);
    assert.doesNotMatch(result.stdout, /^# ts-assay /m);
    assert.match(result.stderr, /AssertionError/);
  });
}
