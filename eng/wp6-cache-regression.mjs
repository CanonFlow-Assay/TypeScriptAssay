// After the offline source build, supply a fresh external output and two seeded npm cache roots.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewedLock } from './wp6-consumer.mjs';
import { fileSha256 } from './wp6-install.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
assert.equal(
  process.argv.length,
  5,
  'usage: node eng/wp6-cache-regression.mjs OUT APPROVED_CACHE EXPANDED_CACHE'
);
const out = resolve(process.argv[2]);
const caches = process.argv.slice(3).map((path) => realpathSync(path));
assert.notEqual(
  realpathSync(join(caches[0], '_cacache')),
  realpathSync(join(caches[1], '_cacache'))
);
assert.ok(out !== repo && !out.startsWith(repo + sep));
mkdirSync(out);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
const results = [];

for (const [index, label] of ['approved', 'expanded'].entries()) {
  const gate = join(out, label);
  mkdirSync(gate);
  const cache = caches[index];
  const run = (name, exe, args, cwd = repo) => {
    const result = spawnSync(exe, args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        npm_config_cache: cache,
        npm_config_offline: 'true',
        npm_config_ignore_scripts: 'true',
        npm_config_audit: 'false',
        npm_config_fund: 'false'
      }
    });
    writeFileSync(join(gate, name + '.out'), result.stdout ?? '');
    writeFileSync(join(gate, name + '.err'), result.stderr ?? '');
    write(join(gate, name + '.json'), {
      cache,
      cwd,
      command: [exe, ...args],
      status: result.status,
      signal: result.signal
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, label + '/' + name + ': ' + result.stderr);
  };
  const wp6 = join(gate, 'wp6');
  const controls = join(gate, 'wp6-evidence-controls');
  run('wp5r', process.execPath, ['eng/wp5r/qualify.mjs', join(gate, 'wp5r')]);
  run('package', process.execPath, ['eng/wp6.mjs', wp6]);
  run('readback', process.execPath, ['eng/validate-wp6-evidence.mjs', gate]);
  run('counterfeits', process.execPath, ['eng/wp6-evidence-controls.mjs', gate, controls]);
  assert.deepEqual(read(join(gate, 'counterfeits.out')), { unchanged: 0, counterfeitRejected: 17 });

  // Reproduce the old resolver in a disposable project. Never execute the resulting packages.
  const summary = read(join(wp6, 'summary.json'));
  const scratch = mkdtempSync(join(tmpdir(), 'wp6-unlocked-'));
  const probe = join(gate, 'unlocked-lock.json');
  try {
    cpSync(join(repo, 'playground/application-template'), scratch, { recursive: true });
    const archive = 'vendor/typescript-assay-0.2.0.tgz';
    mkdirSync(join(scratch, 'vendor'));
    cpSync(join(wp6, summary.package.evidence.first), join(scratch, archive));
    run('unlocked', 'npm', ['install', '--offline', '--ignore-scripts', './' + archive], scratch);
    cpSync(join(scratch, 'package-lock.json'), probe);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const offered = read(probe).packages['node_modules/fastq'].version;
  if (label === 'approved') assert.equal(offered, '1.20.3');
  else {
    const [major, minor, patch] = offered.split('.').map(Number);
    assert.ok(
      major === 1 && (minor > 20 || (minor === 20 && patch > 3)),
      'Need a later eligible fastq'
    );
  }
  const stages = summary.stages.map((stage) => {
    const lock = join(wp6, 'rollback', stage.stage + '-lock.json');
    assert.deepEqual(readFileSync(lock), reviewedLock(stage.packageVersion));
    return {
      stage: stage.stage,
      lock: fileSha256(lock),
      fastq: read(lock).packages['node_modules/fastq'].version,
      installed: stage.installedIntegrity,
      scan: stage.behavior.scanSha256,
      sarif: stage.behavior.scanSarifSha256
    };
  });
  assert.ok(stages.every((stage) => stage.fastq === '1.20.3'));
  results.push({ label, offered, unlocked: fileSha256(probe), stages });
}
assert.deepEqual(results[0].stages, results[1].stages);
write(join(out, 'comparison.json'), results);
console.log(
  JSON.stringify({
    unlocked: results.map((result) => result.offered),
    locked: '1.20.3',
    stagesPerCache: 4,
    counterfeitRejectionsPerCache: 17
  })
);
