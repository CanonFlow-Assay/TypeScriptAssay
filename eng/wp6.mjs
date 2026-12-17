import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageConsumer, checkConsumer } from './wp6-consumer.mjs';
import { gunzipSync } from 'node:zlib';
import { inspectArchive } from './wp6-archive.mjs';
import {
  fileIntegrity,
  fileSha256,
  guardInstallation,
  inventoryDigest,
  verifyInstalled
} from './wp6-install.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
assert.equal(process.argv.length, 3, 'provide a fresh external evidence directory');
const out = resolve(process.argv[2]);
assert.ok(out !== repo && !out.startsWith(repo + sep) && !existsSync(out));
assert.equal(process.version, 'v20.20.2');
assert.equal(process.platform, 'linux');
mkdirSync(out);
mkdirSync(join(out, 'logs'));
mkdirSync(join(out, 'archives'));
const work = mkdtempSync(join(tmpdir(), 'typescriptassay-wp6-'));
const records = [];
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const write = (path, value) => writeFileSync(path, json(value));

function command(
  name,
  executable,
  args,
  cwd = repo,
  allowed = [0],
  pathPrefix = repo + '/node_modules/.bin'
) {
  const started = new Date().toISOString();
  const start = performance.now();
  const result = spawnSync(executable, args, {
    cwd,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      PATH: pathPrefix + ':' + process.env.PATH,
      npm_config_offline: 'true',
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_update_notifier: 'false'
    }
  });
  writeFileSync(join(out, 'logs', name + '.stdout'), result.stdout ?? '');
  writeFileSync(join(out, 'logs', name + '.stderr'), result.stderr ?? '');
  const record = {
    name,
    command: [executable, ...args],
    cwd,
    started,
    finished: new Date().toISOString(),
    durationMs: Math.ceil(performance.now() - start),
    exit: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    allowed
  };
  records.push(record);
  write(join(out, 'commands.json'), records);
  assert.ok(
    !result.error && !result.signal && allowed.includes(result.status),
    name + ' failed: ' + result.stderr
  );
  return result;
}

function producer(label, variantVersion = null) {
  const directory = join(work, label);
  command(label + '-clone', 'git', ['clone', '--no-hardlinks', '--no-checkout', repo, directory]);
  command(label + '-checkout', 'git', ['checkout', '--detach', sourceHead], directory);
  if (variantVersion)
    command(
      label + '-version',
      'npm',
      ['version', variantVersion, '--no-git-tag-version', '--ignore-scripts'],
      directory
    );
  command(label + '-ci', 'npm', ['ci', '--offline', '--ignore-scripts'], directory);
  command(label + '-build', 'npm', ['run', 'build'], directory);
  const status = command(
    label + '-status',
    'git',
    ['status', '--porcelain'],
    directory
  ).stdout.trim();
  if (variantVersion) {
    const changed = command(label + '-changed', 'git', ['diff', '--name-only'], directory)
      .stdout.trim()
      .split('\n');
    assert.deepEqual(changed, ['package-lock.json', 'package.json']);
    assert.notEqual(status, '');
  } else assert.equal(status, '');
  const packed = join(directory, 'packed');
  mkdirSync(packed);
  const result = JSON.parse(
    command(
      label + '-pack',
      'npm',
      ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', packed],
      directory
    ).stdout
  )[0];
  const archive = join(out, 'archives', label + '-' + result.filename);
  cpSync(join(packed, result.filename), archive);
  return {
    label,
    directory,
    version: variantVersion ?? '0.2.0',
    archive,
    filename: result.filename,
    integrity: result.integrity,
    sha256: fileSha256(archive),
    inspection: inspectArchive(readFileSync(archive))
  };
}

const sourceHead = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: repo,
  encoding: 'utf8'
}).stdout.trim();
assert.match(sourceHead, /^[a-f0-9]{40}$/);

function exerciseCli(stage, consumer, packageInfo) {
  const bin = join(consumer, 'node_modules/.bin/ts-assay');
  const destination = join(out, 'rollback', stage);
  mkdirSync(destination, { recursive: true });
  const pathPrefix = join(consumer, 'node_modules/.bin');
  const version = command(stage + '-version', bin, ['--version'], consumer, [0], pathPrefix);
  assert.equal(version.stdout.trim(), packageInfo.version);
  const doctor = command(stage + '-doctor', bin, ['doctor', '.'], consumer, [0], pathPrefix);
  assert.equal(JSON.parse(doctor.stdout).policy.ready, true);
  const jsonPath = join(destination, 'scan.json');
  const sarifPath = join(destination, 'scan.sarif');
  command(
    stage + '-scan',
    bin,
    ['scan', '.', '--json', jsonPath, '--sarif', sarifPath, '--clock', '2026-12-14T00:00:00.000Z'],
    consumer,
    [2],
    pathPrefix
  );
  command(stage + '-read-scan', bin, ['read', jsonPath], consumer, [2], pathPrefix);
  const verifyJson = join(destination, 'verify.json');
  const verifySarif = join(destination, 'verify.sarif');
  command(
    stage + '-verify',
    bin,
    [
      'verify',
      '.',
      '--json',
      verifyJson,
      '--sarif',
      verifySarif,
      '--clock',
      '2026-12-14T00:00:00.000Z'
    ],
    consumer,
    [0],
    pathPrefix
  );
  command(stage + '-read-verify', bin, ['read', verifyJson], consumer, [0], pathPrefix);
  const scan = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const verify = JSON.parse(readFileSync(verifyJson, 'utf8'));
  assert.equal(scan.verdict.kind, 'Inconclusive');
  assert.equal(scan.authoritative, false);
  assert.equal(verify.verdict.kind, 'Pass');
  assert.equal(verify.authoritative, true);
  assert.equal(verify.toolchain.cli, packageInfo.version);
  return {
    scanSha256: fileSha256(jsonPath),
    scanSarifSha256: fileSha256(sarifPath),
    verifySha256: fileSha256(verifyJson),
    verifySarifSha256: fileSha256(verifySarif)
  };
}

try {
  assert.equal(command('source-status', 'git', ['status', '--porcelain']).stdout.trim(), '');
  assert.equal(command('source-head', 'git', ['rev-parse', 'HEAD']).stdout.trim(), sourceHead);
  assert.equal(command('npm-version', 'npm', ['--version']).stdout.trim(), '10.8.2');
  command('archive-tests', process.execPath, ['--test', 'eng/wp6-archive.test.mjs']);

  const first = producer('first');
  const second = producer("second buyer's much longer root");
  const forward = producer('forward-metadata-fixture', '0.2.1');
  assert.ok(
    readFileSync(first.archive).equals(readFileSync(second.archive)),
    'Raw packages differ across roots'
  );
  assert.equal(first.inspection.normalizedDigest, second.inspection.normalizedDigest);
  assert.equal(first.inspection.files.length, 54);
  assert.equal(first.inspection.directories.length, 0);
  assert.notEqual(first.sha256, forward.sha256);
  assert.equal(first.inspection.files.length, forward.inspection.files.length);

  const lifecycleOutput = join(out, 'lifecycle');
  command('installed-lifecycle', process.execPath, ['eng/try-lifecycle.mjs', lifecycleOutput]);
  const lifecycle = JSON.parse(readFileSync(join(lifecycleOutput, 'qualification.json'), 'utf8'));
  assert.equal(lifecycle.completed, true);
  assert.equal(lifecycle.archive.sha256, first.sha256);
  assert.equal(lifecycle.baseline.value.assessment.status, 'ReadyForReview');
  assert.equal(lifecycle.failingAcceptance.value.assessment.status, 'NotReady');
  assert.equal(lifecycle.repairedCandidate.value.assessment.status, 'ReadyForReview');
  assert.equal(lifecycle.negativeControls.length, 25);

  const consumer = join(work, 'independent-consumer');
  cpSync(join(repo, 'playground/application-template'), consumer, { recursive: true });
  const consumerRevision = inventoryDigest(consumer);
  mkdirSync(join(consumer, 'vendor'));
  cpSync(first.archive, join(consumer, 'vendor', first.filename));
  cpSync(forward.archive, join(consumer, 'vendor', forward.filename));
  const lock = join(consumer, 'package-lock.json');
  let currentLock = null;
  const stages = [];
  const install = (stage, packageInfo) => {
    const vendorArchive = join(consumer, 'vendor', packageInfo.filename);
    guardInstallation({
      archive: vendorArchive,
      expectedArchiveSha256: packageInfo.sha256,
      lock,
      expectedLockSha256: currentLock
    });
    stageConsumer(consumer, packageInfo.version);
    command(stage + '-install', 'npm', ['ci', '--offline', '--ignore-scripts'], consumer);
    currentLock = checkConsumer(consumer, packageInfo.version);
    const installed = verifyInstalled(consumer, vendorArchive, packageInfo.version);
    const lockEvidence = JSON.parse(readFileSync(lock, 'utf8'));
    assert.equal(
      lockEvidence.packages['node_modules/typescript-assay'].version,
      packageInfo.version
    );
    assert.equal(
      lockEvidence.packages['node_modules/typescript-assay'].integrity,
      fileIntegrity(vendorArchive)
    );
    cpSync(lock, join(out, 'rollback', stage + '-lock.json'));
    write(join(out, 'rollback', stage + '-installed.json'), installed);
    const behavior = exerciseCli(stage, consumer, packageInfo);
    const record = {
      stage,
      sourceHead,
      consumerRevision,
      package: fileSha256(vendorArchive),
      packageIntegrity: fileIntegrity(vendorArchive),
      packageVersion: packageInfo.version,
      lockSha256: currentLock,
      installedIntegrity: installed.installedIntegrity,
      archiveIntegrity: installed.archiveIntegrity,
      files: installed.files,
      executable: installed.executable,
      behavior
    };
    stages.push(record);
    write(join(out, 'rollback', stage + '.json'), record);
  };
  install('initial', first);
  install('forward', forward);
  install('rollback', first);
  install('forward-reinstall', forward);
  assert.equal(stages[0].installedIntegrity, stages[2].installedIntegrity);
  assert.equal(stages[1].installedIntegrity, stages[3].installedIntegrity);
  assert.equal(stages[0].lockSha256, stages[2].lockSha256);
  assert.equal(stages[1].lockSha256, stages[3].lockSha256);
  assert.equal(stages[0].behavior.scanSha256, stages[2].behavior.scanSha256);
  assert.equal(stages[0].behavior.scanSarifSha256, stages[2].behavior.scanSarifSha256);
  assert.equal(stages[1].behavior.scanSha256, stages[3].behavior.scanSha256);
  assert.equal(stages[1].behavior.scanSarifSha256, stages[3].behavior.scanSarifSha256);

  const negatives = [];
  const preservedLock = currentLock;
  const forwardVendor = join(consumer, 'vendor', forward.filename);
  const preserved = verifyInstalled(consumer, forwardVendor, forward.version);
  const reject = (name, action) => {
    assert.throws(action);
    assert.equal(fileSha256(lock), preservedLock, name + ' changed the lock');
    assert.equal(
      verifyInstalled(consumer, forwardVendor, forward.version).installedIntegrity,
      preserved.installedIntegrity,
      name + ' changed the verified installation'
    );
    negatives.push({ name, rejected: true, preserved: true });
  };
  reject('wrong-archive-digest', () =>
    guardInstallation({
      archive: first.archive,
      expectedArchiveSha256: '0'.repeat(64),
      lock,
      expectedLockSha256: preservedLock
    })
  );
  reject('missing-archive', () =>
    guardInstallation({
      archive: join(consumer, 'vendor/missing.tgz'),
      expectedArchiveSha256: '0'.repeat(64),
      lock,
      expectedLockSha256: preservedLock
    })
  );
  reject('changed-lock', () => {
    const before = readFileSync(lock);
    try {
      writeFileSync(lock, Buffer.concat([before, Buffer.from('\n')]));
      guardInstallation({
        archive: forwardVendor,
        expectedArchiveSha256: forward.sha256,
        lock,
        expectedLockSha256: preservedLock
      });
    } finally {
      writeFileSync(lock, before);
    }
  });
  reject('changed-vendor-archive', () => {
    const before = readFileSync(forwardVendor);
    const changed = Buffer.from(before);
    changed[4] ^= 1;
    assert.ok(gunzipSync(before).equals(gunzipSync(changed)));
    try {
      writeFileSync(forwardVendor, changed);
      guardInstallation({
        archive: forwardVendor,
        expectedArchiveSha256: forward.sha256,
        lock,
        expectedLockSha256: preservedLock
      });
    } finally {
      writeFileSync(forwardVendor, before);
    }
  });
  let unusableExecutableError = null;
  reject('unusable-installed-executable', () => {
    const bin = join(consumer, 'node_modules/.bin/ts-assay');
    const target = join(consumer, 'node_modules/typescript-assay/dist/src/cli.js');
    const mode = statSync(target).mode;
    try {
      chmodSync(target, mode & ~0o111);
      const launch = spawnSync(bin, ['--version'], { cwd: consumer, encoding: 'utf8' });
      unusableExecutableError = launch.error?.code ?? null;
      assert.equal(unusableExecutableError, 'EACCES');
      verifyInstalled(consumer, forwardVendor, forward.version);
    } finally {
      chmodSync(target, mode);
    }
  });
  negatives.at(-1).executionError = unusableExecutableError;
  reject('installed-package-changed', () => {
    const target = join(consumer, 'node_modules/typescript-assay/README.md');
    const before = readFileSync(target);
    try {
      writeFileSync(target, Buffer.concat([before, Buffer.from('\nchanged')]));
      verifyInstalled(consumer, forwardVendor, forward.version);
    } finally {
      writeFileSync(target, before);
    }
  });
  const malformed = join(consumer, 'vendor/malformed.tgz');
  writeFileSync(malformed, 'not a package archive');
  reject('malformed-archive', () =>
    guardInstallation({
      archive: malformed,
      expectedArchiveSha256: fileSha256(malformed),
      lock,
      expectedLockSha256: preservedLock
    })
  );

  const stale = join(work, 'native-stale-lock');
  cpSync(consumer, stale, { recursive: true });
  const staleManifest = join(stale, 'package.json');
  const manifest = JSON.parse(readFileSync(staleManifest, 'utf8'));
  manifest.dependencies['typescript-assay'] = './vendor/' + first.filename;
  writeFileSync(staleManifest, json(manifest));
  const staleResult = command(
    'native-stale-lock',
    'npm',
    ['ci', '--offline', '--ignore-scripts'],
    stale,
    [1]
  );
  assert.match(staleResult.stderr, /npm error code EUSAGE/);
  assert.match(staleResult.stderr, /npm ci.*in sync/);
  assert.match(
    staleResult.stderr,
    /lock file's typescript-assay@0\.2\.1 does not satisfy typescript-assay@0\.2\.0/
  );
  assert.doesNotMatch(staleResult.stderr, /EACCES|permission denied/i);
  assert.equal(fileSha256(lock), preservedLock);
  assert.equal(
    verifyInstalled(consumer, forwardVendor, forward.version).installedIntegrity,
    preserved.installedIntegrity
  );
  negatives.push({
    name: 'native-stale-lock',
    rejected: true,
    preserved: true,
    exit: staleResult.status
  });

  const summary = {
    schema: 'typescriptassay-wp6-qualification/0.1',
    head: sourceHead,
    tree: command('source-tree', 'git', ['rev-parse', 'HEAD^{tree}']).stdout.trim(),
    node: process.version,
    npm: '10.8.2',
    package: {
      version: first.version,
      rawArchivesIdentical: true,
      sha256: first.sha256,
      normalizedDigest: first.inspection.normalizedDigest,
      files: first.inspection.files.length,
      evidence: {
        first: relative(out, first.archive),
        second: relative(out, second.archive)
      }
    },
    forwardFixture: {
      version: forward.version,
      sha256: forward.sha256,
      evidence: relative(out, forward.archive),
      derivedFrom: sourceHead,
      changedFiles: ['package-lock.json', 'package.json'],
      releaseCandidate: false
    },
    lifecycle: {
      completed: true,
      negativeControls: lifecycle.negativeControls.length,
      providerRequests: lifecycle.providerRequests,
      exactArchiveMatched: true
    },
    stages,
    negativeControls: negatives,
    completed: true,
    claims:
      'Pinned local package reproducibility, offline consumer behavior and rollback controls only. No registry, signing, provenance, security or production admission claim.'
  };
  write(join(out, 'summary.json'), summary);
  console.log(
    json({
      head: sourceHead,
      packageFiles: 54,
      stages: stages.length,
      negativeControls: negatives.length,
      completed: true
    })
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
