import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { decodePolicy } from '../src/policy.js';

const example: unknown = JSON.parse(readFileSync('examples/clean/.tsassay.json', 'utf8'));
assert.ok(example && typeof example === 'object');
const spec = {
  kind: 'test',
  id: 'node-tests',
  executable: 'node',
  args: ['--test', 'x y', ';echo', '$HOME', ''],
  timeoutMs: 5000,
  format: 'tap',
  expectedTests: 1
};
const policy = { ...example, schemaVersion: 'ts-assay-policy/0.2', requiredCommands: [spec] };
test('structured policy preserves exact argument boundaries and command order', () => {
  const check = {
    kind: 'check',
    id: 'types',
    executable: 'tsc',
    args: ['--noEmit'],
    timeoutMs: 10000
  };
  const expected = [spec, check];
  const normalized = decodePolicy({ ...policy, requiredCommands: expected });
  assert.deepEqual(normalized.requiredCommands, expected);
  assert.deepEqual(decodePolicy(normalized), normalized);
});
test('policy versions separate trusted strings from structured commands', () => {
  assert.throws(() => decodePolicy({ ...example, requiredCommands: [spec] }));
  for (const commands of [
    [],
    ['node --test'],
    [spec, spec],
    ...[
      { args: 'test' },
      { args: [1] },
      { args: ['\0'] },
      { shell: true },
      { format: 'text' },
      { expectedTests: 0 },
      { timeoutMs: -1 },
      { timeoutMs: 120001 },
      { kind: 'check' },
      { id: '' },
      { executable: ' ' }
    ].map((change) => [{ ...spec, ...change }])
  ]) {
    assert.throws(() => decodePolicy({ ...policy, requiredCommands: commands }));
  }
});
