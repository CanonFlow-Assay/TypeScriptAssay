import assert from 'node:assert/strict';
import { readFileSync, existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { observe } from './wp5-observe.mjs';
import { project, write } from './wp5-project.mjs';
import { readReceipt } from '../dist/src/receipt.js';

const script = (id, body, timeoutMs = 10000) => ({
  kind: 'test',
  id,
  executable: 'node',
  args: ['-e', body],
  timeoutMs,
  format: 'native',
  expectedTests: 1
});
const ok = `const {TS_ASSAY_RUN_ID:runId,TS_ASSAY_SOURCE_DIGEST:sourceDigest}=process.env;
console.log(JSON.stringify({schemaVersion:'ts-assay-tests/0.1',runId,sourceDigest,tests:[{name:'control',status:'passed'}]}));`;
const detached = `const fs=require('node:fs');
const child=require('node:child_process').spawn(process.execPath,['-e','process.on("SIGTERM",()=>{}); setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'});
child.unref();fs.writeFileSync('ready',JSON.stringify([process.pid,child.pid]));`;
const wait = "console.error('running');setInterval(()=>{},1000);";
const cwd =
  `const fs=require('node:fs'), path=require('node:path');
const root=process.cwd(), saved=path.join(path.dirname(root),'saved');
if(path.basename(root)!=='project'||JSON.parse(fs.readFileSync('package.json')).name!=='wp5-load')throw Error('fixture only');
fs.mkdirSync(saved);
for(const name of fs.readdirSync(root))fs.renameSync(path.join(root,name),path.join(saved,name));
fs.rmdirSync(root);
console.error(fs.readlinkSync('/proc/self/cwd'));` + ok;

function signalTest({ child, row, root, ms }) {
  const ready = join(root, 'ready');
  if (!existsSync(ready)) return;
  const pids = JSON.parse(readFileSync(ready));
  if (!pids.every((pid) => row.processes.some((p) => p.pid === pid))) return;
  assert(child.kill('SIGINT'));
  return { signal: 'SIGINT', ms, pids };
}

export async function controls(work, results, limits) {
  const records = [];
  const cases = [
    { name: 'test-cancel', body: detached + wait, action: signalTest, expected: 'cancelled' },
    { name: 'deadline', body: wait, timeout: 800, expected: 'deadline' },
    {
      name: 'output',
      body: 'process.stdout.write(Buffer.alloc(' + String(limits.commandBytes + 65536) + ',97));',
      expected: 'output-limit',
      exit: 3
    },
    {
      name: 'orphan',
      body: detached + ok + 'setTimeout(()=>{},150);',
      expected: 'descendants',
      exit: 3
    },
    { name: 'cwd', body: cwd, expected: 'passed' },
    // A reduced observational ceiling catches this small, bounded allocation
    // during a real command. Keep the kernel ceiling unchanged.
    {
      name: 'rss',
      body: 'globalThis.block=Buffer.alloc(128*1024*1024,1);' + wait,
      expected: 'cancelled',
      limits: { rssMiB: 300 },
      issues: ['rss']
    }
  ];
  for (const c of cases) {
    const commands = [script('probe', c.body, c.timeout)];
    if (c.name !== 'cwd') commands.push(script('pending', ok));
    const root = project(join(work, c.name), 16, commands);
    const out = join(results, c.name);
    const run = await observe({ root, out, limits: { ...limits, ...c.limits }, action: c.action });
    assert.deepEqual(run.issues, c.issues ?? [], c.name);
    assert.equal(run.exit, c.exit ?? 2, c.name);
    assert.equal(run.complete, false, c.name);
    const r = readReceipt(readFileSync(join(out, 'receipt.json')));
    assert.equal(r.verdict.kind, c.exit === 3 ? 'ToolFailure' : 'Inconclusive');
    assert.equal(r.authoritative, false);
    const execution = r.requiredCommands[0].execution;
    assert.equal(execution.outcome, c.expected, c.name);
    const capture = execution.capture;
    const stderr = Buffer.from(capture.stderr, 'base64').toString();
    if (c.name === 'cwd') {
      assert.match(stderr, /project \(deleted\)/);
      assert.equal(r.decisionInputs.inputsFresh, false);
      assert.equal(existsSync(root), false);
    } else assert.equal(r.requiredCommands[1].status, 'not-run');
    if (c.name === 'test-cancel' || c.name === 'orphan') {
      const pids = JSON.parse(readFileSync(join(root, 'ready')));
      if (c.name === 'test-cancel') assert.deepEqual(run.actionRecord.pids, pids);
      for (const pid of pids) {
        assert.ok(run.pids.includes(pid));
        assert.throws(() => lstatSync('/proc/' + pid), { code: 'ENOENT' });
      }
      write(join(out, 'descendants.json'), { pids, gone: true });
    }
    if (c.name === 'output')
      assert.equal(Buffer.byteLength(capture.stdout, 'base64'), limits.commandBytes);
    if (c.name === 'deadline') assert.match(stderr, /running/);
    if (c.name === 'rss') assert.ok(run.peakKiB > c.limits.rssMiB * 1024);
    records.push({
      name: c.name,
      exit: run.exit,
      termination: capture.termination,
      outcome: execution.outcome,
      kind: r.verdict.kind
    });
  }
  // A producer may create an output after preflight. Do not replace it
  // or save half a pair after losing the target directory.
  const protectedOut = join(results, 'protected');
  const target = join(protectedOut, 'receipt.json');
  const protectedRoot = project(join(work, 'protected'), 16, [
    script('collision', cwd + "fs.writeFileSync(process.env.WP5_DEST,'{}',{flag:'wx'});")
  ]);
  const denied = await observe({
    root: protectedRoot,
    out: protectedOut,
    limits,
    env: { WP5_DEST: target }
  });
  assert.equal(denied.exit, 3);
  assert.equal(denied.complete, false);
  assert.deepEqual(denied.issues, ['missing-artifacts']);
  assert.equal(readFileSync(target, 'utf8'), '{}');
  assert.equal(existsSync(join(protectedOut, 'receipt.sarif')), false);
  assert.equal(existsSync(protectedRoot), false);
  assert.match(readFileSync(join(protectedOut, 'stderr'), 'utf8'), /failure artifacts unavailable/);
  records.push({ name: 'protected', exit: denied.exit, unchanged: true });
  const root = project(join(work, 'preflight'), 16);
  for (const [reason, changes, width] of [
    ['file-count', { files: 15 }, 1],
    ['input-bytes', { bytes: 64 }, 1],
    ['concurrency', {}, limits.concurrency + 1]
  ]) {
    const out = join(results, reason);
    const run = await observe({ root, out, width, limits: { ...limits, ...changes } });
    assert.deepEqual(run, {
      mode: 'verify',
      width,
      launched: false,
      issues: [reason],
      complete: false
    });
    assert.equal(existsSync(join(out, 'receipt.json')), false);
    records.push({ name: reason, launched: false });
  }
  return records;
}
