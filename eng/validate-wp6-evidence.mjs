import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractArchive, inspectArchive } from './wp6-archive.mjs';
import { fileIntegrity, fileSha256, inventory, inventoryDigest, sha256 } from './wp6-install.mjs';
import { reviewedLock } from './wp6-consumer.mjs';
import { sourceSetDigest } from '../dist/src/identity.js';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
assert.equal(process.argv.length, 3);
const out = resolve(process.argv[2]);
const packageRoot = resolve(out, 'wp6');
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const evidencePath = (path) => {
  assert.equal(typeof path, 'string');
  const resolved = resolve(packageRoot, path);
  assert.ok(resolved.startsWith(packageRoot + sep), 'Evidence path escapes WP6 root');
  return resolved;
};
const summary = read(join(packageRoot, 'summary.json'));
const currentHead = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: repo,
  encoding: 'utf8'
}).stdout.trim();
assert.equal(summary.head, currentHead);
const currentTree = spawnSync('git', ['rev-parse', 'HEAD^{tree}'], {
  cwd: repo,
  encoding: 'utf8'
}).stdout.trim();
assert.equal(summary.tree, currentTree);
assert.equal(
  readFileSync(join(packageRoot, 'logs/source-tree.stdout'), 'utf8').trim(),
  currentTree
);
assert.equal(summary.schema, 'typescriptassay-wp6-qualification/0.1');
assert.equal(summary.completed, true);
assert.equal(summary.package.rawArchivesIdentical, true);
assert.equal(summary.package.files, 54);
const first = evidencePath(summary.package.evidence.first);
const second = evidencePath(summary.package.evidence.second);
const forward = evidencePath(summary.forwardFixture.evidence);
assert.notEqual(first, second, 'Two independent archive files are required');
assert.equal(existsSync(first), true);
assert.equal(existsSync(second), true);
for (const [name, archive] of [
  ['first', first],
  ["second buyer's much longer root", second],
  ['forward-metadata-fixture', forward]
]) {
  const packed = read(join(packageRoot, 'logs', name + '-pack.stdout'));
  assert.equal(packed.length, 1);
  assert.equal(packed[0].integrity, fileIntegrity(archive));
  assert.equal(packed[0].filename, 'typescript-assay-' + packed[0].version + '.tgz');
}
assert.equal(fileSha256(first), summary.package.sha256);
assert.equal(fileSha256(second), summary.package.sha256);
assert.ok(readFileSync(first).equals(readFileSync(second)));
assert.equal(
  inspectArchive(readFileSync(first)).normalizedDigest,
  summary.package.normalizedDigest
);
assert.equal(
  inspectArchive(readFileSync(second)).normalizedDigest,
  summary.package.normalizedDigest
);
assert.equal(fileSha256(forward), summary.forwardFixture.sha256);
assert.equal(summary.forwardFixture.releaseCandidate, false);
assert.deepEqual(summary.forwardFixture.changedFiles, ['package-lock.json', 'package.json']);
assert.equal(summary.lifecycle.completed, true);
assert.equal(summary.lifecycle.negativeControls, 25);
assert.equal(summary.lifecycle.providerRequests, 0);
assert.equal(summary.lifecycle.exactArchiveMatched, true);
const lifecycle = read(join(packageRoot, 'lifecycle/qualification.json'));
const lifecycleLock = readFileSync(join(packageRoot, 'lifecycle/consumer/package-lock.json'));
assert.deepEqual(lifecycleLock, reviewedLock('0.2.0'));
assert.equal(lifecycle.consumer.lockSha256, sha256(lifecycleLock));
const installs = read(join(packageRoot, 'lifecycle/commands.json')).filter(
  ({ command }) => command[0] === 'npm' && ['install', 'ci'].includes(command[1])
);
assert.equal(installs.length, 1);
assert.deepEqual(installs[0].command, ['npm', 'ci', '--offline', '--ignore-scripts']);
assert.equal(installs[0].exitCode, 0);
assert.equal(installs[0].signal, null);
const expectedLifecycleControls = [
  'missing-retained-failing-acceptance',
  'original-test-minimum-lowered',
  'new-acceptance-changed-after-failure',
  'original-test-source-changed',
  'contract-pin-changed',
  'archive-changed',
  'installed-package-changed',
  'compiler-bytes-changed',
  'original-requirement-dropped',
  'baseline-evidence-changed',
  'stale-probe-source',
  'stale-built-runtime',
  'engine-evidence-changed',
  'forged-ready-label-with-failed-raw-tests',
  'forged-test-projection-with-failed-raw-TAP',
  'duplicate-application-field',
  'duplicate-package-pin-field',
  'duplicate-plan-field',
  'forged-engine-empty-source-scope',
  'forged-engine-policy-digest',
  'forged-engine-required-command',
  'forged-engine-command-exit',
  'failed-preparation-diagnostics-retained',
  'unregistered-probe',
  'output-overlaps-source'
];
assert.deepEqual(
  lifecycle.negativeControls.map((control) => control.id),
  expectedLifecycleControls
);
for (const [index, control] of lifecycle.negativeControls.entries()) {
  if (index <= 17 || index === 22 || index === 23) {
    assert.equal(control.value.assessment?.status ?? control.value.status, 'ContextRequired');
    assert.equal(control.execution.exitCode, 2);
  } else if (index >= 18 && index <= 21) {
    assert.equal(control.rejected, true);
    assert.equal(typeof control.reason, 'string');
  }
}
assert.equal(lifecycle.negativeControls[22].inspected, true);
assert.equal(lifecycle.negativeControls[24].execution.exitCode, 2);
assert.equal(lifecycle.completed, true);
assert.equal(lifecycle.producer.commit, summary.head);
assert.equal(lifecycle.producer.tree, summary.tree);
assert.equal(lifecycle.producer.dirty, false);
assert.equal(lifecycle.archive.sha256, summary.package.sha256);
assert.equal(lifecycle.negativeControls.length, summary.lifecycle.negativeControls);
assert.equal(lifecycle.providerRequests, summary.lifecycle.providerRequests);
assert.equal(lifecycle.probes.length, 3);
assert.equal(lifecycle.baseline.value.assessment.status, 'ReadyForReview');
assert.equal(lifecycle.failingAcceptance.value.assessment.status, 'NotReady');
assert.equal(lifecycle.repairedCandidate.value.assessment.status, 'ReadyForReview');
assert.equal(summary.stages.length, 4);
const expectedStages = [
  { name: 'initial', version: '0.2.0', archive: first },
  { name: 'forward', version: '0.2.1', archive: forward },
  { name: 'rollback', version: '0.2.0', archive: first },
  { name: 'forward-reinstall', version: '0.2.1', archive: forward }
];
const templateRoot = join(repo, 'playground/application-template');
const consumerRevision = inventoryDigest(templateRoot);
const expectedSources = inventory(templateRoot)
  .filter((entry) => /\.tsx?$/.test(entry.path))
  .map((entry) => ({
    path: entry.path,
    digest: entry.sha256,
    byteLength: readFileSync(join(templateRoot, entry.path)).length,
    disposition: 'analyzed'
  }));
const expectedSourceDigest = sourceSetDigest(expectedSources);
const expectedPolicy = readFileSync(join(templateRoot, '.tsassay.json'), 'utf8');
const expectedConfigDigest = fileSha256(join(templateRoot, 'tsconfig.json'));
const scratch = mkdtempSync(join(tmpdir(), 'wp6-validate-'));
const genuineProjections = new Map();

function genuineReadback(stage, archive, action, expectedExit) {
  const root = join(scratch, stage.name + '-' + action);
  const modules = join(root, 'node_modules');
  mkdirSync(modules, { recursive: true });
  extractArchive(readFileSync(archive), join(modules, 'typescript-assay'));
  for (const dependency of ['typescript', 'fast-glob'])
    symlinkSync(join(repo, 'node_modules', dependency), join(modules, dependency), 'dir');
  const cli = join(modules, 'typescript-assay/dist/src/cli.js');
  const receipt = join(packageRoot, 'rollback', stage.name, action + '.json');
  const result = spawnSync(process.execPath, [cli, 'read', receipt], {
    cwd: root,
    encoding: 'utf8',
    timeout: 20000
  });
  assert.equal(
    result.status,
    expectedExit,
    stage.name + ' ' + action + ' readback: ' + result.stderr
  );
  const projection = JSON.parse(result.stdout);
  assert.equal(projection.kind, 'ReceiptReadback');
  assert.equal(projection.complianceClaim, false);
  return projection;
}

try {
  for (const [index, expected] of expectedStages.entries()) {
    const stage = summary.stages[index];
    assert.equal(stage.stage, expected.name);
    assert.equal(stage.sourceHead, summary.head);
    assert.equal(stage.consumerRevision, consumerRevision);
    assert.equal(stage.packageVersion, expected.version);
    assert.equal(stage.package, fileSha256(expected.archive));
    assert.equal(stage.packageIntegrity, fileIntegrity(expected.archive));
    assert.equal(
      stage.archiveIntegrity,
      inspectArchive(readFileSync(expected.archive)).normalizedDigest
    );
    const lockPath = join(packageRoot, 'rollback', expected.name + '-lock.json');
    assert.deepEqual(readFileSync(lockPath), reviewedLock(expected.version));
    assert.equal(stage.lockSha256, fileSha256(lockPath));
    const lock = read(lockPath);
    assert.equal(lock.packages['node_modules/typescript-assay'].version, expected.version);
    assert.equal(lock.packages['node_modules/typescript-assay'].integrity, stage.packageIntegrity);
    const installedPath = join(packageRoot, 'rollback', expected.name + '-installed.json');
    const installed = read(installedPath);
    assert.equal(installed.version, expected.version);
    assert.equal(installed.archiveSha256, stage.package);
    assert.equal(installed.archiveIntegrity, stage.archiveIntegrity);
    assert.equal(installed.entries.length, 54);
    assert.equal(stage.files, 54);
    assert.equal(sha256(JSON.stringify(installed.entries)), stage.installedIntegrity);
    assert.equal(installed.installedIntegrity, stage.installedIntegrity);
    assert.deepEqual(installed.executable, {
      path: 'node_modules/.bin/ts-assay',
      target: 'node_modules/typescript-assay/dist/src/cli.js',
      mode: 0o775
    });
    const archiveFiles = new Map(
      inspectArchive(readFileSync(expected.archive)).files.map((entry) => [
        entry.path.slice('package/'.length),
        entry
      ])
    );
    const installedPaths = installed.entries.map((entry) => entry.path);
    assert.equal(new Set(installedPaths).size, 54, 'Duplicate installed member');
    assert.deepEqual(
      [...installedPaths].sort(),
      [...archiveFiles.keys()].sort(),
      'Installed and archive member sets differ'
    );
    const cliEntry = installed.entries.find((entry) => entry.path === 'dist/src/cli.js');
    assert.ok(cliEntry, 'Installed CLI is missing');
    assert.equal(installed.executable.mode, cliEntry.mode);
    for (const entry of installed.entries) {
      const archived = archiveFiles.get(entry.path);
      assert.ok(archived, 'Unexpected retained installed member');
      assert.equal(entry.sha256, archived.sha256);
      assert.equal(entry.size, archived.size);
      assert.ok(Number.isInteger(entry.mode));
      assert.equal(
        entry.mode,
        archived.mode | 0o020 | (entry.path === 'dist/src/cli.js' ? 0o111 : 0),
        'Unexpected npm installed mode'
      );
    }
    const behaviorPaths = {
      scanSha256: join(packageRoot, 'rollback', expected.name, 'scan.json'),
      scanSarifSha256: join(packageRoot, 'rollback', expected.name, 'scan.sarif'),
      verifySha256: join(packageRoot, 'rollback', expected.name, 'verify.json'),
      verifySarifSha256: join(packageRoot, 'rollback', expected.name, 'verify.sarif')
    };
    for (const [key, path] of Object.entries(behaviorPaths))
      assert.equal(stage.behavior[key], fileSha256(path));
    const scan = read(behaviorPaths.scanSha256);
    const verify = read(behaviorPaths.verifySha256);
    for (const receipt of [scan, verify]) {
      assert.deepEqual(receipt.identity.sources, expectedSources, 'Unexpected consumer sources');
      assert.equal(receipt.identity.sourceDigest, expectedSourceDigest);
      assert.equal(receipt.identity.policy.raw, expectedPolicy);
      assert.equal(receipt.identity.policy.rawDigest, sha256(expectedPolicy));
      assert.deepEqual(receipt.projectConfig.chain, [
        { digest: expectedConfigDigest, path: 'tsconfig.json' }
      ]);
    }
    assert.equal(scan.verdict.kind, 'Inconclusive');
    assert.equal(scan.authoritative, false);
    assert.equal(verify.verdict.kind, 'Pass');
    assert.equal(verify.authoritative, true);
    assert.equal(scan.toolchain.cli, expected.version);
    assert.equal(verify.toolchain.cli, expected.version);
    assert.equal(scan.packageLockDigest, stage.lockSha256);
    assert.equal(verify.packageLockDigest, stage.lockSha256);
    assert.ok(scan.scope.scannedPaths.length > 0);
    assert.ok(verify.requiredCommands.every((command) => command.status === 'passed'));
    assert.equal(scan.artifacts.sarifDigest, fileSha256(behaviorPaths.scanSarifSha256));
    assert.equal(verify.artifacts.sarifDigest, fileSha256(behaviorPaths.verifySarifSha256));
    const scanProjection = genuineReadback(expected, expected.archive, 'scan', 2);
    const verifyProjection = genuineReadback(expected, expected.archive, 'verify', 0);
    assert.deepEqual(scanProjection, {
      kind: 'ReceiptReadback',
      schemaVersion: scan.schemaVersion,
      mode: scan.mode,
      verdict: scan.verdict,
      recordedAuthoritative: scan.authoritative,
      complianceClaim: false,
      projectConfigRecorded: true
    });
    assert.deepEqual(verifyProjection, {
      kind: 'ReceiptReadback',
      schemaVersion: verify.schemaVersion,
      mode: verify.mode,
      verdict: verify.verdict,
      recordedAuthoritative: verify.authoritative,
      complianceClaim: false,
      projectConfigRecorded: true
    });
    genuineProjections.set(expected.name, { scan: scanProjection, verify: verifyProjection });
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
assert.equal(summary.stages[0].lockSha256, summary.stages[2].lockSha256);
assert.equal(summary.stages[1].lockSha256, summary.stages[3].lockSha256);
assert.equal(summary.stages[0].installedIntegrity, summary.stages[2].installedIntegrity);
assert.equal(summary.stages[1].installedIntegrity, summary.stages[3].installedIntegrity);
assert.equal(summary.stages[0].behavior.scanSha256, summary.stages[2].behavior.scanSha256);
assert.equal(summary.stages[1].behavior.scanSha256, summary.stages[3].behavior.scanSha256);
assert.equal(
  summary.stages[0].behavior.scanSarifSha256,
  summary.stages[2].behavior.scanSarifSha256
);
assert.equal(
  summary.stages[1].behavior.scanSarifSha256,
  summary.stages[3].behavior.scanSarifSha256
);
assert.deepEqual(
  summary.negativeControls.map((control) => control.name),
  [
    'wrong-archive-digest',
    'missing-archive',
    'changed-lock',
    'changed-vendor-archive',
    'unusable-installed-executable',
    'installed-package-changed',
    'malformed-archive',
    'native-stale-lock'
  ]
);
for (const control of summary.negativeControls) {
  assert.equal(control.rejected, true);
  assert.equal(control.preserved, true);
}
assert.equal(summary.negativeControls[4].executionError, 'EACCES');
const focused = read(resolve(out, 'wp5r/summary.json'));
assert.deepEqual(focused.failed, []);
assert.equal(focused.cases.length, 8);

const expectedCommands = [
  ['source-status', 0],
  ['source-head', 0],
  ['npm-version', 0],
  ['archive-tests', 0]
];
const producerNames = ['first', "second buyer's much longer root", 'forward-metadata-fixture'];
for (const producer of producerNames) {
  expectedCommands.push([producer + '-clone', 0], [producer + '-checkout', 0]);
  if (producer === 'forward-metadata-fixture') expectedCommands.push([producer + '-version', 0]);
  expectedCommands.push([producer + '-ci', 0], [producer + '-build', 0], [producer + '-status', 0]);
  if (producer === 'forward-metadata-fixture') expectedCommands.push([producer + '-changed', 0]);
  expectedCommands.push([producer + '-pack', 0]);
}
expectedCommands.push(['installed-lifecycle', 0]);
for (const stage of expectedStages) {
  for (const [action, exit] of [
    ['install', 0],
    ['version', 0],
    ['doctor', 0],
    ['scan', 2],
    ['read-scan', 2],
    ['verify', 0],
    ['read-verify', 0]
  ])
    expectedCommands.push([stage.name + '-' + action, exit]);
}
expectedCommands.push(['native-stale-lock', 1], ['source-tree', 0]);
const commands = read(join(packageRoot, 'commands.json'));
assert.equal(commands.length, expectedCommands.length);
assert.equal(commands.length, 55);
assert.notEqual(
  commands.find((record) => record.name === 'first-checkout').cwd,
  commands.find((record) => record.name === "second buyer's much longer root-checkout").cwd,
  'Independent producer roots must differ'
);
const consumerRoot = commands.find((record) => record.name === 'initial-install').cwd;
for (const [index, [name, exit]] of expectedCommands.entries()) {
  const record = commands[index];
  assert.equal(record.name, name);
  assert.equal(record.exit, exit, name + ' exit');
  assert.deepEqual(record.allowed, [exit], name + ' allowed exit');
  assert.equal(record.signal, null);
  assert.equal(record.error, null);
  assert.ok(
    Array.isArray(record.command) && record.command.every((part) => typeof part === 'string')
  );
  assert.equal(existsSync(join(packageRoot, 'logs', name + '.stdout')), true, name + ' stdout');
  assert.equal(existsSync(join(packageRoot, 'logs', name + '.stderr')), true, name + ' stderr');
  const fixedCommand = {
    'source-status': ['git', 'status', '--porcelain'],
    'source-head': ['git', 'rev-parse', 'HEAD'],
    'npm-version': ['npm', '--version'],
    'archive-tests': [process.execPath, '--test', 'eng/wp6-archive.test.mjs'],
    'installed-lifecycle': [process.execPath, 'eng/try-lifecycle.mjs'],
    'native-stale-lock': ['npm', 'ci', '--offline', '--ignore-scripts'],
    'source-tree': ['git', 'rev-parse', 'HEAD^{tree}']
  }[name];
  if (fixedCommand)
    assert.deepEqual(
      name === 'installed-lifecycle' ? record.command.slice(0, 2) : record.command,
      fixedCommand,
      name + ' command'
    );
  if (name === 'installed-lifecycle') {
    assert.equal(record.command.length, 3);
    assert.match(record.command[2], /\/wp6\/lifecycle$/);
  }
  if (name === 'native-stale-lock') {
    assert.notEqual(record.cwd, consumerRoot);
    assert.match(record.cwd, /\/native-stale-lock$/);
  }
  const producer = producerNames.find((namePrefix) => name.startsWith(namePrefix + '-'));
  if (producer) {
    const clone = commands.find((candidate) => candidate.name === producer + '-clone');
    const producerRoot = clone.command.at(-1);
    assert.equal(clone.cwd, repo);
    assert.deepEqual(clone.command, [
      'git',
      'clone',
      '--no-hardlinks',
      '--no-checkout',
      repo,
      producerRoot
    ]);
    assert.equal(
      new Set(
        producerNames.map((namePrefix) =>
          commands.find((candidate) => candidate.name === namePrefix + '-clone').command.at(-1)
        )
      ).size,
      3,
      'Producer roots must be distinct'
    );
    const action = name.slice(producer.length + 1);
    if (action !== 'clone') assert.equal(record.cwd, producerRoot, name + ' working directory');
    const expected = {
      checkout: ['git', 'checkout', '--detach', summary.head],
      version: ['npm', 'version', '0.2.1', '--no-git-tag-version', '--ignore-scripts'],
      ci: ['npm', 'ci', '--offline', '--ignore-scripts'],
      build: ['npm', 'run', 'build'],
      status: ['git', 'status', '--porcelain'],
      changed: ['git', 'diff', '--name-only'],
      pack: [
        'npm',
        'pack',
        '--offline',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        join(producerRoot, 'packed')
      ]
    };
    if (action !== 'clone') assert.deepEqual(record.command, expected[action], name + ' command');
  }
  if (name.endsWith('-install')) {
    assert.equal(record.cwd, consumerRoot);
    assert.deepEqual(record.command, ['npm', 'ci', '--offline', '--ignore-scripts']);
  }
  for (const stage of expectedStages) {
    const action = name.startsWith(stage.name + '-') ? name.slice(stage.name.length + 1) : '';
    if (!['version', 'doctor', 'scan', 'read-scan', 'verify', 'read-verify'].includes(action))
      continue;
    assert.equal(record.cwd, consumerRoot, name + ' consumer working directory');
    assert.equal(
      record.command[0],
      join(consumerRoot, 'node_modules/.bin/ts-assay'),
      name + ' must use installed bin'
    );
    const root = join(packageRoot, 'rollback', stage.name);
    const scanJson = join(root, 'scan.json');
    const verifyJson = join(root, 'verify.json');
    const portable = (parts) =>
      parts.map((part) => {
        const marker = '/wp6/rollback/';
        const index = part.indexOf(marker);
        return index < 0 ? part : part.slice(index + 1);
      });
    const expectedArguments = {
      version: ['--version'],
      doctor: ['doctor', '.'],
      scan: [
        'scan',
        '.',
        '--json',
        join('wp6/rollback', stage.name, 'scan.json'),
        '--sarif',
        join('wp6/rollback', stage.name, 'scan.sarif'),
        '--clock',
        '2026-12-14T00:00:00.000Z'
      ],
      'read-scan': ['read', join('wp6/rollback', stage.name, 'scan.json')],
      verify: [
        'verify',
        '.',
        '--json',
        join('wp6/rollback', stage.name, 'verify.json'),
        '--sarif',
        join('wp6/rollback', stage.name, 'verify.sarif'),
        '--clock',
        '2026-12-14T00:00:00.000Z'
      ],
      'read-verify': ['read', join('wp6/rollback', stage.name, 'verify.json')]
    };
    assert.deepEqual(
      portable(record.command.slice(1)),
      expectedArguments[action],
      name + ' arguments'
    );
    const stdout = readFileSync(join(packageRoot, 'logs', name + '.stdout'), 'utf8');
    if (action === 'version') assert.equal(stdout.trim(), stage.version);
    if (action === 'doctor') assert.equal(JSON.parse(stdout).policy.ready, true);
    if (action === 'scan' || action === 'verify') {
      assert.match(stdout, new RegExp('^TypeScriptAssay ' + action + '$', 'm'));
      assert.match(
        stdout,
        new RegExp('^verdict: ' + (action === 'scan' ? 'Inconclusive' : 'Pass') + '$', 'm')
      );
    }
    if (action.startsWith('read-')) {
      const projection = JSON.parse(stdout);
      const receipt = read(action === 'read-scan' ? scanJson : verifyJson);
      assert.equal(projection.mode, receipt.mode);
      assert.deepEqual(projection.verdict, receipt.verdict);
      assert.deepEqual(
        projection,
        genuineProjections.get(stage.name)[action === 'read-scan' ? 'scan' : 'verify']
      );
    }
  }
}
const staleDiagnostic = readFileSync(join(packageRoot, 'logs/native-stale-lock.stderr'), 'utf8');
assert.match(staleDiagnostic, /npm error code EUSAGE/);
assert.match(staleDiagnostic, /npm ci.*in sync/);
assert.match(
  staleDiagnostic,
  /lock file's typescript-assay@0\.2\.1 does not satisfy typescript-assay@0\.2\.0/
);
assert.doesNotMatch(staleDiagnostic, /EACCES|permission denied/i);
const archiveTests = readFileSync(join(packageRoot, 'logs/archive-tests.stdout'), 'utf8');
assert.match(archiveTests, /^# tests 21$/m);
assert.match(archiveTests, /^# pass 21$/m);
assert.match(archiveTests, /^# fail 0$/m);
console.log(
  JSON.stringify({
    head: summary.head,
    packageFiles: 54,
    stages: 4,
    negativeControls: 8,
    commands: 55,
    genuineReadbacks: 8
  })
);
