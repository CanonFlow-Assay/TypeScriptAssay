import { strict as assert } from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { canonicalJson, sha256 } from '../src/canonical.js';
import { evaluateOwned, writeArtifacts } from '../src/evidence.js';
import { loadPolicy } from '../src/policy.js';
import { readReceipt } from '../src/receipt.js';

const { TS_ASSAY_RUN_ID, TS_ASSAY_SOURCE_DIGEST } = process.env;
if (TS_ASSAY_RUN_ID && TS_ASSAY_SOURCE_DIGEST)
  console.log('ts-assay ' + TS_ASSAY_RUN_ID + ' ' + TS_ASSAY_SOURCE_DIGEST);
const dir = mkdtempSync(join(tmpdir(), 'wp3 authority '));
const out = process.env.WP3_TRACES ? mkdtempSync(join(process.env.WP3_TRACES, 'proof-')) : dir;
test.after(() => rmSync(dir, { force: true, recursive: true }));
const cli = resolve('dist/src/cli.js');
const example: unknown = JSON.parse(readFileSync('examples/clean/.tsassay.json', 'utf8'));
assert.ok(example && typeof example === 'object');
const configure = (label: string, commands: readonly unknown[]) => {
  const root = join(dir, label);
  cpSync('examples/clean', root, { recursive: true });
  cpSync('package-lock.json', join(root, 'package-lock.json'));
  const policy = canonicalJson({
    ...example,
    schemaVersion: 'ts-assay-policy/0.2',
    requiredCommands: commands
  });
  writeFileSync(join(root, '.tsassay.json'), policy);
  writeFileSync(join(out, label + '.policy.json'), policy);
  return root;
};
const observe = async (
  label: string,
  commands: readonly unknown[],
  mode: 'scan' | 'verify' = 'verify'
) => {
  const root = configure(label, commands);
  const result = await evaluateOwned(loadPolicy(root), mode, new AbortController().signal);
  const json = join(out, label + '.json'),
    sarif = join(out, label + '.sarif');
  writeArtifacts(result, json, sarif);
  const receipt = readReceipt(readFileSync(json));
  assert.equal(receipt.schemaVersion, 'ts-assay-receipt/0.4');
  assert.equal(receipt.artifacts.sarifDigest, sha256(readFileSync(sarif)));
  assert.deepEqual(receipt, result.receipt);
  return result.receipt;
};
const prelude = `const {TS_ASSAY_RUN_ID:runId,TS_ASSAY_SOURCE_DIGEST:sourceDigest}=process.env;
const tests=[{name:"one",status:"passed"}];
const emit=change=>console.log(JSON.stringify({schemaVersion:"ts-assay-tests/0.1",runId,sourceDigest,tests,...change}));
`;
const producer = (id: string, program: string, format = 'native') => ({
  kind: 'test',
  id,
  format,
  expectedTests: 1,
  timeoutMs: 5000,
  executable: 'node',
  args: ['-e', prelude + program]
});
const good = producer('native', 'emit({});');
const check = {
  id: 'check',
  kind: 'check',
  executable: 'node',
  args: ['-e', 'console.error("compiled")'],
  timeoutMs: 5000
};
const xml = producer(
  'xml',
  `console.log('<!-- ts-assay '+runId+' '+sourceDigest+' -->\\n<testsuite tests="1" failures="0" errors="0" skipped="0"><testcase name="one"/></testsuite>')`,
  'junit'
);

test('verified live reports bind exact raw streams, command order and receipt readback', async () => {
  const result = await observe('pass', [check, good, xml]);
  assert.ok(result.authoritative);
  assert.deepEqual(
    result.requiredCommands.map((x) => x.execution?.report?.passed),
    [undefined, 1, 1]
  );
  const [first, second, third] = result.requiredCommands;
  assert.ok(first?.execution && second?.execution && third?.execution);
  assert.equal(Buffer.from(first.execution.capture.stderr, 'base64').toString(), 'compiled\n');
  const row = second.execution;
  const reject = (changed: unknown) =>
    assert.throws(() =>
      readReceipt(canonicalJson({ ...result, requiredCommands: [first, changed, third] }))
    );
  for (const fields of [
    { runId: '1'.repeat(32) },
    { sourceDigest: '2'.repeat(64) },
    { stdout: '!!!' },
    { stderr: 'YQ==' },
    { durationMs: 9000 },
    { finishedAt: '2020-01-01T00:00:00.000Z' },
    { exitCode: 7 },
    { termination: 'deadline' }
  ]) {
    reject({ ...second, execution: { ...row, capture: { ...row.capture, ...fields } } });
  }
  reject({ ...second, execution: { ...row, report: { ...row.report, passed: 100 } } });
  reject({ ...second, execution: undefined });
  reject(first);
  assert.throws(() =>
    readReceipt(canonicalJson({ ...result, schemaVersion: 'ts-assay-receipt/0.3' }))
  );
});
test('scan never launches producers or imports a previous verification', async () => {
  const r = await observe('scan', [check, good], 'scan');
  assert.equal(r.verdict.kind, 'Inconclusive');
  assert.ok(r.requiredCommands.every((c) => c.status === 'not-run' && c.execution === undefined));
});
test('missing, empty, all-skipped, partial, undercounted and stale reports cannot pass', async () => {
  const empty = producer('zero', 'emit({tests:[]});');
  const skipped = producer('skipped', 'tests[0].status="skipped";emit({});');
  const partial = {
    ...producer('partial', 'tests.push({name:"two",status:"skipped"});emit({});'),
    expectedTests: 2
  };
  const original = producer(
    'original',
    'const raw=JSON.stringify({schemaVersion:"ts-assay-tests/0.1",runId,sourceDigest,tests});require("node:fs").writeFileSync("last.json",raw);console.log(raw)'
  );
  const stale = producer(
    'stale',
    'console.log(require("node:fs").readFileSync("last.json","utf8"));'
  );
  const rows = [
    producer('missing', ''),
    empty,
    skipped,
    partial,
    { ...good, expectedTests: 2 },
    original,
    stale
  ];
  const r = await observe('gaps', rows);
  assert.equal(r.verdict.kind, 'Inconclusive');
  assert.deepEqual(
    r.requiredCommands.map((c) => c.execution?.outcome),
    ['missing', 'zero-tests', 'skipped', 'skipped', 'count-mismatch', 'passed', 'stale']
  );
});
test('launch failure, wrong source, malformed and contradictory producers cannot hide a failure', async () => {
  const r = await observe('broken', [
    { ...good, id: 'absent', executable: 'not-a-real-producer-wp3' },
    producer('wrong', 'emit({sourceDigest:"f".repeat(64)});'),
    producer('broken', 'console.log("{")'),
    producer('falsepass', 'tests[0].status="failed";emit({})'),
    producer('falsefail', 'emit({});process.exitCode=1'),
    producer('failure', 'tests[0].status="failed";emit({});process.exitCode=1')
  ]);
  assert.equal(r.verdict.kind, 'ToolFailure');
  assert.deepEqual(
    r.requiredCommands.map((c) => c.execution?.outcome),
    ['launch-failed', 'wrong-source', 'malformed', 'contradiction', 'contradiction', 'failed']
  );
  assert.equal(r.requiredCommands.at(-1)?.status, 'failed');
});
test('a valid failed case outranks absent evidence', async () => {
  const r = await observe('failure', [
    producer('missing', ''),
    producer('failed', 'tests[0].status="failed";emit({});process.exitCode=1')
  ]);
  assert.equal(r.verdict.kind, 'Fail');
  assert.equal(r.requiredCommands.at(1)?.execution?.report?.failed, 1);
});
test('source drift between successful commands survives restoration', async () => {
  const r = await observe('drift', [
    producer('changed', 'emit({});require("node:fs").appendFileSync("src/domain/order.ts","\\n");'),
    producer(
      'restored',
      'const fs=require("node:fs"),p="src/domain/order.ts";fs.truncateSync(p,fs.statSync(p).size-1);emit({});'
    )
  ]);
  assert.equal(r.verdict.kind, 'Inconclusive');
  assert.equal(r.decisionInputs.inputsFresh, false);
  assert.deepEqual(
    readFileSync(join(dir, 'drift/src/domain/order.ts')),
    readFileSync('examples/clean/src/domain/order.ts')
  );
});
test('deadline preserves completed, interrupted and pending commands in order', async () => {
  const r = await observe('timeout', [
    check,
    { ...producer('slow', 'console.error("started");setInterval(()=>{},1000)'), timeoutMs: 650 },
    good
  ]);
  assert.equal(r.verdict.kind, 'Inconclusive');
  assert.deepEqual(
    r.requiredCommands.map((c) => c.status),
    ['passed', 'incomplete', 'not-run']
  );
  const partial = r.requiredCommands.at(1)?.execution;
  assert.equal(partial?.outcome, 'deadline');
  assert.equal(Buffer.from(partial.capture.stderr, 'base64').toString(), 'started\n');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(
    signal + ' yields a readable partial CLI receipt and reaps a detached grandchild',
    async () => {
      const program = `const fs=require('node:fs');const child=require('node:child_process').spawn(process.execPath,['-e','process.on("SIGTERM",()=>{}); setInterval(()=>{},1000)'],{stdio:'ignore',detached:true});console.log("partial");fs.writeFileSync("ready",process.pid+" "+child.pid);setInterval(()=>{},1000)`;
      const root = configure(signal, [
        check,
        { ...producer('slow', program), timeoutMs: 15000 },
        good
      ]);
      const json = join(out, signal + '.json'),
        sarif = join(out, signal + '.sarif');
      const args = [cli, 'verify', root, '--json', json, '--sarif', sarif];
      const proc = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const stdout: Buffer[] = [],
        stderr: Buffer[] = [];
      proc.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
      proc.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
      const ended = new Promise<number | null>((resolve, reject) => {
        proc.once('error', reject);
        proc.once('close', resolve);
      });
      try {
        const ready = join(root, 'ready');
        for (let i = 0; i < 600 && !existsSync(ready) && proc.exitCode === null; i++)
          await pause(20);
        assert.ok(existsSync(ready));
        const pids = readFileSync(ready, 'utf8').split(' ').map(Number);
        assert.equal(pids.length, 2);
        await pause(70);
        assert.ok(pids.every((pid) => pid > 1 && existsSync('/proc/' + String(pid))));
        proc.kill(signal === 'SIGINT' ? 'SIGINT' : 'SIGTERM');
        const exit = await ended;
        const gone = pids.map((pid) => !existsSync('/proc/' + String(pid)));
        writeFileSync(
          join(out, signal + '.command.json'),
          canonicalJson({ args, signal, exit, pids, gone })
        );
        writeFileSync(join(out, signal + '.stdout'), Buffer.concat(stdout));
        writeFileSync(join(out, signal + '.stderr'), Buffer.concat(stderr));
        assert.equal(exit, 2);
        assert.deepEqual(gone, [true, true]);
        const receipt = readReceipt(readFileSync(json));
        assert.equal(receipt.verdict.kind, 'Inconclusive');
        assert.equal(receipt.artifacts.sarifDigest, sha256(readFileSync(sarif)));
        assert.deepEqual(
          receipt.requiredCommands.map((c) => c.status),
          ['passed', 'incomplete', 'not-run']
        );
        const partial = receipt.requiredCommands.at(1)?.execution;
        assert.equal(partial?.outcome, 'cancelled');
        assert.equal(Buffer.from(partial.capture.stdout, 'base64').toString(), 'partial\n');
        const read = spawnSync(process.execPath, [cli, 'read', json]);
        writeFileSync(join(out, signal + '.read.stdout'), read.stdout);
        assert.equal(read.status, 2);
      } finally {
        if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
        await ended;
      }
    }
  );
}
