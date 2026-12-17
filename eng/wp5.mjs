import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { sha256 } from '../dist/src/canonical.js';
import { maxBytes } from '../dist/src/commands.js';
import { matrix } from './wp5-matrix.mjs';
import { cancelActive } from './wp5-observe.mjs';
import { cancellation } from './wp5-cancellation.mjs';
import { controls } from './wp5-controls.mjs';
import { write } from './wp5-project.mjs';

const read = (path) => readFileSync(path, 'utf8');
const doc = (path) => JSON.parse(read(path));
const command = (name, args) => execFileSync(name, args, { encoding: 'utf8' }).trim();
const [work, results] = process.argv.slice(2).map((p) => resolve(p));
assert.equal(process.argv.length, 4);
assert.equal(process.version, 'v20.20.2');
assert.equal(process.platform, 'linux');
assert.equal(process.arch, 'x64');
assert.equal(command('uname', ['-r']), '7.0.0-44-generic');
assert.equal(command('stat', ['-fc', '%T', '/sys/fs/cgroup']), 'cgroup2fs');
const policy = read('eng/wp5-limits.json');
assert.equal(
  sha256(policy),
  '5b573e0abb3c52a45a9eae237b6e63f386bc6569d8c5dc1e2a5d62e335c2d432',
  'unapproved limits'
);
const limits = Object.freeze(JSON.parse(policy));
assert.equal(limits.commandBytes, maxBytes);
mkdirSync(results);
mkdirSync(work);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, cancelActive);
const host = {
  head: command('git', ['rev-parse', 'HEAD']),
  tree: command('git', ['rev-parse', 'HEAD^{tree}']),
  kernel: command('uname', ['-srmo']),
  cpu: read('/proc/cpuinfo').match(/^model name\s*:\s*(.+)$/m)?.[1],
  availableProcessors: command('nproc', []),
  memory: read('/proc/meminfo').split('\n').slice(0, 3),
  manager: command('systemctl', ['--version']).split('\n')[0],
  node: process.version,
  typescript: doc('node_modules/typescript/package.json').version,
  nodeDigest: sha256(readFileSync(process.execPath)),
  compilerDigest: sha256(readFileSync('node_modules/typescript/lib/typescript.js')),
  lock: sha256(readFileSync('package-lock.json')),
  limits
};
write(join(results, 'host.json'), host);
const measured = await matrix(work, results, limits);
write(join(results, 'matrix.json'), measured);
await cancellation(work, results, limits);
const failures = await controls(work, results, limits);
write(join(results, 'controls.json'), failures);

const rows = [];
for (const name of readdirSync(results, { withFileTypes: true })
  .filter((item) => item.isDirectory())
  .map((d) => d.name)) {
  const folder = join(results, name);
  const r = doc(join(folder, 'result.json'));
  if (!r.launched) {
    assert.ok(['file-count', 'input-bytes', 'concurrency'].includes(name));
    assert.equal(r.complete, false);
    continue;
  }
  const samples = read(join(folder, 'samples.jsonl'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(r.samples, samples.length);
  assert.equal(
    r.peakKiB,
    Math.max(...samples.map((x) => x.processes.reduce((sum, p) => sum + p.rssKiB, 0)))
  );
  assert.equal(
    r.peakTasks,
    Math.max(...samples.map((x) => x.processes.reduce((sum, p) => sum + p.tasks, 0)))
  );
  assert.ok(r.peakKiB > 0 && r.peakKiB <= limits.rssMiB * 1024);
  assert.ok(
    r.peakTasks <= limits.tasks &&
      r.cleanupMs <= limits.cleanupMs &&
      r.durationMs <= limits.seconds * 1000
  );
  assert.ok(r.outputBytes <= limits.output && r.artifactBytes <= limits.artifacts);
  assert.deepEqual(r.remaining, []);
  assert.deepEqual(
    r.issues,
    name === 'rss' ? ['rss'] : name === 'protected' ? ['missing-artifacts'] : []
  );
  assert.equal(r.complete, r.exit === 0 && r.verdict === 'Pass');
  rows.push({
    name,
    elapsedMs: r.durationMs,
    cleanupMs: r.cleanupMs,
    rssKiB: r.peakKiB,
    tasks: r.peakTasks,
    verdict: r.verdict ?? null,
    exit: r.exit,
    samples: r.samples,
    scopes: r.groups.length,
    output: r.outputBytes,
    artifacts: r.artifactBytes
  });
}
assert.equal(rows.length, 25);
assert.equal(rows.filter((r) => r.verdict === 'Pass').length, 10);
assert.equal(failures.length, 10);
for (const count of [128, 1024]) {
  const pair = ['a', 'b'].map((suffix) =>
    doc(join(results, count + '-parallel-' + suffix, 'command.json'))
  );
  const [first, second] = pair.map((p) => Date.parse(p.started));
  assert.ok(
    Math.abs(first - second) <
      Math.min(
        ...measured
          .find((r) => r.count === count)
          .runs.filter((r) => r.width === 2)
          .map((r) => r.durationMs)
      )
  );
}
assert.equal(host.head, command('git', ['rev-parse', 'HEAD']));
const summary = {
  head: host.head,
  tree: host.tree,
  measured: 16,
  controls: failures.length + 2,
  rows
};
write(join(results, 'summary.json'), summary);
console.log(JSON.stringify(summary));
