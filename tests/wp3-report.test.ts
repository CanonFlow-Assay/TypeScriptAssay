import { strict as assert } from 'node:assert';
import test from 'node:test';
import { decodeReport } from '../src/test-report.js';
import type { TestFormat } from '../src/commands.js';

const runId = '0'.repeat(32),
  sourceDigest = '1'.repeat(64);
const marker = `ts-assay ${runId} ${sourceDigest}`;
const native = JSON.stringify({
  schemaVersion: 'ts-assay-tests/0.1',
  runId,
  sourceDigest,
  tests: [
    { name: 'ok', status: 'passed' },
    { name: 'bad', status: 'failed' },
    { name: 'skip', status: 'skipped' }
  ]
});
const tap = `TAP version 13
# ${marker}
# Subtest: ok
ok 1 - ok
# Subtest: bad
not ok 2 - bad
# Subtest: skip
ok 3 - skip # SKIP
1..3
# tests 3
# suites 0
# pass 1
# fail 1
# cancelled 0
# skipped 1
# todo 0
`;
const junit = `<!-- ${marker} -->
<testsuite name="sample" tests="3" errors="0" failures="1" skipped="1">
 <testcase name="ok"/>
 <testcase name="bad"><failure>mismatch &amp; details</failure></testcase>
 <testcase name="skip"><skipped/></testcase>
</testsuite>`;
const read = (format: TestFormat, raw: string) => decodeReport(format, Buffer.from(raw));
test('native, flat Node TAP and single-suite JUnit agree on individual cases and totals', () => {
  const expected = read('native', native);
  assert.deepEqual(read('tap', tap), expected);
  assert.deepEqual(read('junit', junit), expected);
  assert.deepEqual([expected.passed, expected.failed, expected.skipped], [1, 1, 1]);
});
test('native input rejects extra counts, duplicate JSON members, names and unknown outcomes', () => {
  for (const raw of [
    native.replace('{', '{"count":1,'),
    native.replace('{', '{"tests":[],'),
    native.replace('"bad"', '"ok"'),
    native.replace('failed', 'todo')
  ])
    assert.throws(() => read('native', raw));
  assert.throws(() => decodeReport('native', Buffer.from([255])));
});
test('TAP rejects counterfeit totals, multiple streams, skips disguised as passes and broken plans', () => {
  for (const raw of [
    tap + tap,
    tap.replace('1..3', '1..30'),
    tap.replace('pass 1', 'pass 2'),
    tap.replace('ok 2', 'ok 1'),
    tap.replace(' # SKIP', ''),
    tap.replace('ok 1', 'Bail out!\nok 1'),
    tap.replace('# fail 1', ''),
    tap.replace('todo 0', 'todo 1'),
    tap.replace(marker, '')
  ])
    assert.throws(() => read('tap', raw));
});
test('JUnit rejects extra documents, unsafe XML, contradictory totals, duplicate attributes and outcomes', () => {
  for (const raw of [
    junit + junit,
    junit.replace('tests="3"', 'tests="30"'),
    junit.replace('<testcase', '<testcase name="other"'),
    junit.replace('<skipped/>', '<skipped/><failure/>'),
    junit.replace('mismatch', '&unknown;'),
    junit.replace('</failure>', '</skipped>'),
    '<!DOCTYPE x>' + junit,
    junit.replace(marker, '')
  ])
    assert.throws(() => read('junit', raw));
});
