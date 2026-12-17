import { strict as assert } from 'node:assert';
import test, { type TestContext } from 'node:test';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { projectCommand } from '../src/command-evidence.js';
import { decide } from '../src/verdict.js';
import { existsSync } from 'node:fs';
import { capture } from '../src/process-owner.js';
import { maxBytes, type CommandSpec } from '../src/commands.js';
const invoke = (
  args: readonly string[],
  timeoutMs = 5000,
  executable = 'node',
  signal = new AbortController().signal
) =>
  capture(
    { kind: 'check', id: 'probe', executable, args, timeoutMs },
    process.cwd(),
    'a'.repeat(64),
    signal
  );
const decode = (s: string) => Buffer.from(s, 'base64').toString();
// Use real systemd scopes. Faults are confined to this test worker after the
// ownership handshake and, for deadline probes, after the first stop request.
type Fault = 'ENODEV' | 'ENOENT' | 'EACCES' | 'scope-present' | 'pid-present' | 'pid-denied';
type Scenario = 'success' | 'failure' | 'deadline';
const teardown = async (context: TestContext, scenario: Scenario, fault: Fault) => {
  const fs = process.getBuiltinModule('node:fs');
  const { readFileSync, lstatSync } = fs;
  const probes = new Set<string>();
  let group = '';
  let reads = 0;
  let injected = 0;
  const errors: string[] = [];
  const fail = (code: string): never => {
    injected++;
    errors.push(code);
    throw Object.assign(new Error('WP3R controlled observation failure'), { code });
  };
  const slow = scenario === 'deadline';
  const args = [
    '-e',
    'console.log(process.ppid,process.pid);' +
      (slow ? 'setInterval(()=>{},1000)' : scenario === 'failure' ? 'process.exitCode=9' : '')
  ];
  const spec: CommandSpec = {
    kind: 'check',
    id: 'probe',
    executable: 'node',
    args,
    timeoutMs: slow ? 650 : 5000
  };
  const digest = 'a'.repeat(64);
  try {
    context.mock.method(fs, 'readFileSync', (...params: unknown[]): unknown => {
      const path = params[0];
      if (typeof path === 'string' && path.endsWith('.scope/cgroup.events')) {
        group = path.slice(0, -'/cgroup.events'.length);
        reads++;
        if (reads > (slow ? 2 : 1)) {
          if (fault === 'scope-present') fail('ENOENT');
          if (fault === 'ENODEV' && !slow && injected > 0) fail('ENOENT');
          if (fault.startsWith('E')) fail(fault);
        }
      }
      return Reflect.apply(readFileSync, fs, params);
    });
    context.mock.method(fs, 'lstatSync', (...params: unknown[]): unknown => {
      const path = params[0];
      if (typeof path === 'string' && group && (path === group || /^\/proc\/\d+$/.test(path))) {
        probes.add(path);
        if (path !== group && fault === 'pid-denied') fail('EACCES');
        if (
          (path === group && fault === 'scope-present') ||
          (path !== group && fault === 'pid-present')
        ) {
          injected++;
          return lstatSync('.');
        }
      }
      return Reflect.apply(lstatSync, fs, params);
    });
    syncBuiltinESMExports();
    const result = await capture(spec, process.cwd(), digest, new AbortController().signal);
    const pids = decode(result.stdout).trim().split(' ').map(Number);
    const command = projectCommand(spec, result);
    const decision = decide({
      mode: 'verify',
      packageLockDigest: digest,
      requiredCommands: [command],
      findings: [],
      decisionInputs: { expectedCommands: [spec.id], inputsFresh: true, toolFailures: [] },
      projectConfig: {
        chain: [{ path: 'tsconfig.json', digest }],
        effectiveCompilerOptionsDigest: digest,
        complete: true
      },
      scope: {
        complete: true,
        scannedPaths: ['probe.ts'],
        domainPaths: ['probe.ts'],
        boundaryPaths: [],
        excludedPaths: [],
        unloadedPaths: [],
        unmatchedGlobs: []
      }
    });
    const trace = {
      scenario,
      fault,
      group,
      pids,
      probes: [...probes],
      reads,
      injected,
      errors,
      result,
      decision
    };
    if (process.env.WP3R_TRACES)
      fs.writeFileSync(
        join(process.env.WP3R_TRACES, scenario + '-' + fault + '.json'),
        JSON.stringify(trace) + '\n'
      );
    return trace;
  } finally {
    context.mock.restoreAll();
    syncBuiltinESMExports();
  }
};

const checkTeardown = async (
  context: TestContext,
  scenario: Scenario,
  faults: readonly Fault[]
) => {
  const rows = [];
  for (const fault of faults) rows.push(await teardown(context, scenario, fault));
  for (const { group, pids, fault, probes, injected, result, decision } of rows) {
    const uncertain = fault !== 'ENODEV' && fault !== 'ENOENT';
    const slow = scenario === 'deadline';
    const success = scenario === 'success';
    assert.equal(
      result.termination,
      uncertain ? 'cleanup-failed' : slow ? 'deadline' : 'exited',
      fault
    );
    assert.equal(
      decision.verdict.kind,
      uncertain ? 'ToolFailure' : slow ? 'Inconclusive' : success ? 'Pass' : 'Fail',
      fault
    );
    assert.equal(decision.authoritative, !uncertain && success, fault);
    if (!slow) assert.equal(result.exitCode, success ? 0 : 9);
    assert.ok(injected > 0, fault);
    assert.ok(group.endsWith('/ts-assay-' + result.runId + '.scope'));
    assert.equal(pids.length, 2);
    assert.ok(probes.includes(group));
    assert.ok(probes.includes('/proc/' + String(pids[0])));
    if (slow) assert.ok(probes.includes('/proc/' + String(pids[1])));
    assert.equal(existsSync(group), false);
    for (const pid of pids) {
      assert.ok(Number.isSafeInteger(pid) && pid > 1);
      assert.equal(existsSync('/proc/' + String(pid)), false);
    }
  }
};

test('the command owner preserves literal arguments and two independent byte streams', async (t) => {
  const args = ['$(false)', 'a;b', 'x y', '*', '', '$HOME', '"'];
  const row = await invoke([
    '-e',
    'process.stdout.write(JSON.stringify(process.argv.slice(1)));process.stderr.write(Buffer.from([255,0]))',
    ...args
  ]);
  assert.equal(row.termination, 'exited');
  assert.deepEqual(JSON.parse(decode(row.stdout)), args);
  assert.equal(row.stderr, '/wA=');
  await checkTeardown(t, 'success', ['ENODEV', 'ENOENT']);
});
test('failed launch and an ordinary nonzero test exit remain distinct', async (t) => {
  assert.equal((await invoke([], 5000, 'ts-assay-absent-1234567')).termination, 'launch-failed');
  const failed = await invoke(['-e', 'process.exit(9)']);
  assert.equal(failed.termination, 'exited');
  assert.equal(failed.exitCode, 9);
  await checkTeardown(t, 'failure', ['ENODEV', 'ENOENT']);
});
test('deadline and output exhaustion bound uncooperative producers', async (t) => {
  const deadline = await invoke(
    ['-e', 'process.on("SIGTERM",()=>{});setInterval(()=>{},1000)'],
    400
  );
  assert.equal(deadline.termination, 'deadline');
  assert.ok(deadline.durationMs < 4000);
  const flood = await invoke([
    '-e',
    'process.stdout.write(Buffer.alloc(2000000));setInterval(()=>{},1000)'
  ]);
  assert.equal(flood.termination, 'output-limit');
  assert.equal(Buffer.from(flood.stdout, 'base64').length, maxBytes);
  await checkTeardown(t, 'deadline', ['ENODEV', 'ENOENT', 'pid-present']);
});
test('a detached child with closed pipes prevents success and leaves no live process', async (t) => {
  const row = await invoke([
    '-e',
    `const child = require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'});child.unref();console.log(child.pid)`
  ]);
  assert.equal(row.termination, 'descendants');
  const pid = Number(decode(row.stdout));
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  assert.ok(!existsSync('/proc/' + String(pid)));
  await checkTeardown(t, 'success', ['scope-present', 'pid-present', 'pid-denied', 'EACCES']);
});
test('pre-cancelled work cannot start', async () => {
  const result = await invoke(['-e', 'console.log(1)'], 5000, 'node', AbortSignal.abort());
  assert.equal(result.termination, 'cancelled');
  assert.equal(result.stdout, '');
});
