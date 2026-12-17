import { promisify } from 'node:util';
import { spawn, execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { maxBytes } from './commands.js';
import type { Declaration } from './commands.js';

export type Termination =
  | 'exited'
  | 'launch-failed'
  | 'signalled'
  | 'deadline'
  | 'cancelled'
  | 'output-limit'
  | 'unavailable'
  | 'descendants'
  | 'cleanup-failed';
export interface Capture {
  readonly runId: string;
  readonly sourceDigest: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly durationMs: number;
  readonly exitCode: number | null;
  readonly termination: Termination;
  readonly stdout: string;
  readonly stderr: string;
}

const entry = fileURLToPath(new URL('./scope-entry.js', import.meta.url));
const hasCode = (error: unknown, code: string): boolean =>
  error instanceof Error && 'code' in error && error.code === code;
const retiring = (error: unknown): boolean => hasCode(error, 'ENODEV') || hasCode(error, 'ENOENT');

// A kernfs file can disappear between open and read. Neither error on a
// control file proves that its parent scope or any recorded PID is gone.
const population = (group: string): 'live' | 'empty' | 'retiring' | 'unknown' => {
  try {
    const events = readFileSync(group + '/cgroup.events', 'utf8');
    if (/^populated 1$/m.test(events)) return 'live';
    if (/^populated 0$/m.test(events)) return 'empty';
    return 'unknown';
  } catch (error) {
    return retiring(error) ? 'retiring' : 'unknown';
  }
};

const gone = (path: string): boolean => {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return hasCode(error, 'ENOENT');
  }
};

const confirmCleanup = async (
  group: string,
  unit: string,
  observed: ReadonlySet<string>,
  stopDescendants: () => void
): Promise<boolean> => {
  let certain = true;
  for (let i = 0; ; i++) {
    const state = population(group);
    if (state === 'empty' || (state === 'retiring' && gone(group))) break;
    if (state === 'live') stopDescendants();
    // Never silently collect a possibly populated group as a normal exit.
    if (state === 'unknown' || i === 40) {
      certain = false;
      break;
    }
    await pause(20);
  }
  if (!gone(group)) {
    try {
      await promisify(execFile)('/usr/bin/systemctl', ['--user', 'stop', unit], {
        timeout: 1500,
        killSignal: 'SIGKILL'
      });
    } catch {
      // --collect can remove the unit before systemctl arrives. The exact
      // directory and process checks below decide whether cleanup succeeded.
    }
  }
  const paths = [group, ...observed];
  for (let i = 0; i <= 40; i++) {
    if (paths.map(gone).every(Boolean)) return certain;
    if (i < 40) await pause(20);
  }
  return false;
};

// The owner is outside the scope. A new session or closed output pipes cannot
// detach a descendant from cgroup.kill. No policy process starts before the ack.
export const capture = async (
  spec: Declaration,
  root: string,
  sourceDigest: string,
  signal: AbortSignal
): Promise<Capture> => {
  const runId = randomBytes(16).toString('hex');
  const unit = 'ts-assay-' + runId + '.scope';
  const legacy = typeof spec === 'string';
  const argv = legacy ? ['/bin/sh', '-c', spec] : [spec.executable, ...spec.args];
  const timeout = legacy ? 120000 : spec.timeoutMs;
  const limit = legacy ? 10 * maxBytes : maxBytes;
  const startedAt = new Date().toISOString();
  const start = performance.now();
  const observed = new Set<string>();
  let group: string | undefined;
  let reason: Termination | undefined;
  const stdout: Buffer[] = [],
    stderr: Buffer[] = [];
  let bytes = 0;
  let code: number | null = null;
  if (signal.aborted) reason = 'cancelled';
  else
    try {
      const child = spawn(
        '/usr/bin/systemd-run',
        [
          '--user',
          '--scope',
          '--quiet',
          '--collect',
          '--unit=' + unit,
          '-p',
          'RuntimeMaxSec=' + String(Math.ceil(timeout / 1000) + 5) + 's',
          '-p',
          'TimeoutStopSec=1s',
          '--',
          process.execPath,
          entry,
          ...argv
        ],
        {
          cwd: root,
          env: {
            ...process.env,
            ...(legacy ? {} : { TS_ASSAY_RUN_ID: runId, TS_ASSAY_SOURCE_DIGEST: sourceDigest })
          },
          shell: false,
          detached: true,
          stdio: ['pipe', 'pipe', 'pipe', 'pipe']
        }
      );
      const stop = (why: Termination) => {
        if (why === 'cleanup-failed') reason = why;
        else reason ??= why;
        try {
          if (group && population(group) === 'live') {
            for (const pid of readFileSync(group + '/cgroup.procs', 'utf8').split('\n')) {
              if (/^[1-9][0-9]*$/.test(pid)) observed.add('/proc/' + pid);
            }
            writeFileSync(group + '/cgroup.kill', '1');
          }
        } catch (error) {
          if (!retiring(error)) reason = 'cleanup-failed';
        }
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      };
      const onAbort = () => stop('cancelled');
      const timer = setTimeout(
        () => stop('deadline'),
        Math.max(1, timeout - (performance.now() - start))
      );
      signal.addEventListener('abort', onAbort, { once: true });
      const collect = (dest: Buffer[]) => (chunk: Buffer) => {
        const size = Math.min(chunk.length, limit - bytes);
        if (size > 0) dest.push(chunk.subarray(0, size));
        bytes += size;
        if (size < chunk.length) stop('output-limit');
      };
      child.stdout.on('data', collect(stdout));
      child.stderr.on('data', collect(stderr));
      for (const stream of [child.stdin, child.stdout, child.stderr, child.stdio[3]]) {
        stream?.on('error', () => stop('unavailable'));
      }
      let header = '';
      child.stdio[3]?.on('data', (chunk: Buffer) => {
        header += chunk.toString();
        if (!header.endsWith('\n')) return;
        const path = header.slice(3, -1);
        if (
          reason ||
          group ||
          !header.startsWith('0::/') ||
          !path.endsWith('/' + unit) ||
          path.includes('..') ||
          path.includes('\n')
        ) {
          stop('unavailable');
          return;
        }
        try {
          const candidate = '/sys/fs/cgroup' + path;
          accessSync(candidate + '/cgroup.kill', constants.W_OK);
          if (child.pid === undefined || population(candidate) !== 'live')
            throw new Error('Inactive scope');
          group = candidate;
          observed.add('/proc/' + String(child.pid));
          child.stdin.end('start');
        } catch {
          stop('unavailable');
        }
      });
      let cutoff: NodeJS.Timeout | undefined;
      try {
        code = await new Promise<number | null>((resolve) => {
          child.once('error', () => {
            stop('unavailable');
            resolve(null);
          });
          child.once('exit', (status) => {
            code = status;
            if (group) {
              const state = population(group);
              if (state === 'live') stop('descendants');
              if (state === 'unknown') stop('cleanup-failed');
            }
            // Never depend on EOF from a process which held a copy of a pipe.
            cutoff = setTimeout(() => {
              stop('cleanup-failed');
              child.stdout.destroy();
              child.stderr.destroy();
              child.stdio[3]?.destroy();
              resolve(status);
            }, 1500);
          });
          child.once('close', resolve);
        });
      } finally {
        clearTimeout(timer);
        clearTimeout(cutoff);
        signal.removeEventListener('abort', onAbort);
      }
      if (group) {
        const clean = await confirmCleanup(group, unit, observed, () => stop('descendants'));
        if (!clean) reason = 'cleanup-failed';
      } else reason ??= 'unavailable';
    } catch {
      reason = group ? 'cleanup-failed' : 'unavailable';
    }
  const durationMs = Math.floor(performance.now() - start);
  if (signal.aborted) reason ??= 'cancelled';
  if (durationMs >= timeout) reason ??= 'deadline';
  const termination =
    reason ??
    (code === null || code === 126 ? 'signalled' : code === 127 ? 'launch-failed' : 'exited');
  return {
    runId,
    sourceDigest,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs,
    exitCode: code,
    termination,
    stdout: Buffer.concat(stdout).toString('base64'),
    stderr: Buffer.concat(stderr).toString('base64')
  };
};
