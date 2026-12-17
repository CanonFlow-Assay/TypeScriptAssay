import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, lstatSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { inventory, write, clock, mib } from './wp5-project.mjs';

import { readReceipt } from '../dist/src/receipt.js';
import { sha256 } from '../dist/src/canonical.js';
import { exitCode } from '../dist/src/verdict.js';

const read = (path) => readFileSync(path, 'utf8').trim();
function optional(path) {
  try {
    return read(path);
  } catch (error) {
    if (['ENOENT', 'ESRCH', 'ENODEV'].includes(error.code)) return '';
    throw error;
  }
}
function absent(path) {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return error.code === 'ENOENT';
  }
}
const groupOf = (pid) => optional('/proc/' + pid + '/cgroup').slice(3);
const numbers = (raw) =>
  raw
    .split(/\s+/)
    .filter((s) => /^[1-9]\d*$/.test(s))
    .map(Number);
const delay = 20;

function sample(pid, unit, groups, pids) {
  const processes = [],
    scopes = [];
  const todo = new Set([pid]);
  for (const g of groups) for (const p of numbers(optional(g + '/cgroup.procs'))) todo.add(p);
  for (const p of todo) {
    const proc = '/proc/' + p;
    const relative = groupOf(p);
    if (!relative.startsWith('/') || relative.includes('..')) continue;
    const path = '/sys/fs/cgroup' + relative;
    if (!path.endsWith('/' + unit) && !(/\/ts-assay-[a-f0-9]{32}\.scope$/.test(path) && p !== pid))
      continue;
    groups.add(path);
    const stat = optional(proc + '/status');
    if (!stat) continue;
    pids.add(p);
    processes.push({
      pid: p,
      group: relative,
      rssKiB: Number(stat.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0),
      tasks: Number(stat.match(/^Threads:\s+(\d+)/m)?.[1] ?? 0)
    });
    for (const child of numbers(optional(proc + '/task/' + p + '/children'))) todo.add(child);
    for (const child of numbers(optional(path + '/cgroup.procs'))) todo.add(child);
  }
  for (const path of groups) {
    const events = optional(path + '/cgroup.events');
    if (!events) continue;
    const state = { path, events };
    for (const name of [
      'memory.current',
      'memory.peak',
      'memory.max',
      'memory.swap.max',
      'memory.events',
      'pids.current',
      'pids.max',
      'pids.events'
    ])
      state[name] = optional(path + '/' + name);
    scopes.push(state);
  }
  return {
    processes,
    scopes,
    rssKiB: processes.reduce((s, p) => s + p.rssKiB, 0),
    tasks: processes.reduce((s, p) => s + p.tasks, 0)
  };
}

const running = new Set();
let interrupted = false;

export function cancelActive() {
  interrupted = true;
  for (const stop of running) stop('interrupted');
}

export async function observe({
  root,
  out,
  limits,
  mode = 'verify',
  width = 1,
  action,
  env = {},
  imports = []
}) {
  mkdirSync(out);
  const unit = 'ts-wp5-' + randomUUID() + '.scope';
  const file = join(out, 'receipt.json'),
    sarif = join(out, 'receipt.sarif');
  const cli = resolve('dist/src/cli.js');
  const args = [
    '--user',
    '--scope',
    '--collect',
    '--quiet',
    '--unit=' + unit,
    '-p',
    'RuntimeMaxSec=' + (limits.seconds + limits.cleanupMs / 1000) + 's',
    '-p',
    'TimeoutStopSec=1s',
    '-p',
    'MemoryMax=' + limits.mib + 'M',
    '-p',
    'MemorySwapMax=0',
    '-p',
    'TasksMax=' + limits.tasks,
    '--',
    process.execPath,
    ...imports.flatMap((path) => ['--import', path]),
    cli,
    mode,
    root,
    '--json',
    file,
    '--sarif',
    sarif,
    '--clock',
    clock
  ];
  const executable = '/usr/bin/systemd-run';
  const manifest = {
    root,
    mode,
    width,
    unit,
    executable,
    args,
    env,
    limits,
    cwd: process.cwd(),
    executablePath: resolve('node_modules/.bin') + ':' + process.env.PATH,
    started: new Date().toISOString()
  };
  write(join(out, 'command.json'), manifest);
  const failures = new Set();
  let input;
  if (interrupted) throw Error('Qualification interrupted');
  try {
    if (
      !Number.isInteger(width) ||
      width < 1 ||
      width > limits.concurrency ||
      running.size >= limits.concurrency
    )
      throw Error('concurrency');
    input = inventory(root, limits);
  } catch (error) {
    const record = { mode, width, launched: false, issues: [error.message], complete: false };
    write(join(out, 'result.json'), record);
    return record;
  }
  const groups = new Set(),
    pids = new Set();
  const started = performance.now();
  const child = spawn(executable, args, {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env, PATH: resolve('node_modules/.bin') + ':' + process.env.PATH }
  });
  let outputBytes = 0,
    peakKiB = 0,
    peakTasks = 0,
    samples = 0,
    hit = false,
    ended = false,
    stopped;
  const elapsed = () => Math.ceil(performance.now() - started);
  const stop = (issue) => {
    failures.add(issue);
    if (stopped === undefined) {
      stopped = elapsed();
      child.kill('SIGTERM');
    }
  };
  running.add(stop);
  const done = new Promise((resolveDone) => {
    child.once('error', (e) => {
      failures.add('launch: ' + e.message);
    });
    child.once('close', (exit, signal) => {
      ended = true;
      resolveDone({ exit, signal });
    });
  });
  for (const stream of ['stdout', 'stderr']) {
    const path = join(out, stream);
    writeFileSync(path, '');
    child[stream].on('data', (data) => {
      const left = Math.max(0, limits.output - outputBytes);
      outputBytes += data.length;
      if (left) appendFileSync(path, data.subarray(0, left));
      if (data.length > left) stop('output');
    });
  }
  let actionRecord;
  while (!ended) {
    const ms = elapsed();
    try {
      const row = sample(child.pid, unit, groups, pids);
      peakKiB = Math.max(peakKiB, row.rssKiB);
      peakTasks = Math.max(peakTasks, row.tasks);
      for (const state of row.scopes) {
        if (
          state.path.endsWith('/' + unit) &&
          state['memory.max'] &&
          state['memory.swap.max'] &&
          state['pids.max']
        ) {
          hit = true;
          if (
            Number(state['memory.max']) !== limits.mib * mib ||
            state['memory.swap.max'] !== '0' ||
            Number(state['pids.max']) !== limits.tasks
          )
            stop('controller');
        }
        if (
          /^((?:oom|oom_kill|oom_group_kill|max) [1-9])/m.test(state['memory.events']) ||
          /^max [1-9]/m.test(state['pids.events'])
        )
          stop('controller-event');
      }
      appendFileSync(
        join(out, 'samples.jsonl'),
        JSON.stringify({ ms, wallMs: Date.now(), ...row }) + '\n'
      );
      samples++;
      if (row.rssKiB > limits.rssMiB * 1024) stop('rss');
      if (row.tasks > limits.tasks) stop('tasks');
      if (ms > limits.seconds * 1000) stop('deadline');
      if (action && actionRecord === undefined)
        actionRecord = action({ child, row, ms, root, out });
    } catch (error) {
      stop('monitor: ' + error.message);
    }
    if (stopped !== undefined && ms - stopped > limits.cleanupMs - 1500) child.kill('SIGKILL');
    await pause(delay);
  }
  const status = await done;
  running.delete(stop);
  const durationMs = elapsed();
  const cleanupStart = stopped ?? durationMs;
  if (!hit || !pids.has(child.pid) || !peakKiB) failures.add('missing-samples');
  if (durationMs > limits.seconds * 1000) failures.add('deadline');
  // Collection can lag after the last task exits. Stop only the exact
  // transient units we observed in the launched CLI's process tree.
  // Command scopes must have retired before the CLI may return.
  for (const group of groups) {
    if (absent(group)) continue;
    const own = group.endsWith('/' + unit);
    if (!own) failures.add('uncollected-command');
    const events = optional(group + '/cgroup.events');
    const procs = optional(group + '/cgroup.procs');
    if (!absent(group) && (!/^populated 0$/m.test(events) || procs))
      failures.add('outer-survivors');
    const args = ['--user', 'stop', basename(group)];
    const done = spawnSync('/usr/bin/systemctl', args, {
      encoding: 'utf8',
      timeout: 1500,
      killSignal: 'SIGKILL'
    });
    write(join(out, own ? 'stop.json' : basename(group) + '.stop.json'), {
      group,
      events,
      procs,
      args,
      exit: done.status,
      stdout: done.stdout,
      stderr: done.stderr
    });
  }
  const paths = [...groups, ...[...pids].map((p) => '/proc/' + p)];
  while (elapsed() - cleanupStart < limits.cleanupMs && !paths.every(absent)) await pause(delay);
  const remaining = paths.filter((path) => !absent(path));
  const cleanupMs = elapsed() - cleanupStart;
  if (remaining.length || cleanupMs > limits.cleanupMs) failures.add('cleanup');
  if (status.signal || status.exit === null) failures.add('abnormal-exit');
  let artifactBytes = 0;
  try {
    for (const path of [file, sarif]) artifactBytes += lstatSync(path).size;
    if (artifactBytes > limits.artifacts) failures.add('artifact-bytes');
  } catch {
    failures.add('missing-artifacts');
  }
  let verdict;
  if (!failures.has('missing-artifacts') && !failures.has('artifact-bytes')) {
    try {
      const receipt = readReceipt(readFileSync(file));
      verdict = receipt.verdict.kind;
      if (
        receipt.mode !== mode ||
        exitCode(verdict) !== status.exit ||
        receipt.authoritative !== (verdict === 'Pass' && mode === 'verify') ||
        receipt.artifacts.sarifDigest !== sha256(readFileSync(sarif))
      )
        failures.add('invalid-evidence');
    } catch {
      failures.add('invalid-evidence');
    }
  }
  const result = {
    mode,
    verdict,
    cleanupMs,
    width,
    input,
    launched: true,
    unit,
    pid: child.pid,
    ...status,
    outputBytes,
    artifactBytes,
    durationMs,
    peakKiB,
    peakTasks,
    samples,
    groups: [...groups],
    pids: [...pids],
    remaining,
    actionRecord,
    issues: [...failures],
    complete: failures.size === 0 && status.exit === 0 && verdict === 'Pass' && mode === 'verify'
  };
  write(join(out, 'result.json'), result);
  return result;
}
