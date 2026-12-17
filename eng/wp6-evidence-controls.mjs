import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileSha256, sha256 } from './wp6-install.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
assert.equal(process.argv.length, 4);
const gate = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
assert.ok(out !== repo && !out.startsWith(repo + sep) && !existsSync(out));
mkdirSync(out);
const validate = join(repo, 'eng/validate-wp6-evidence.mjs');
const alternate = join(repo, 'tests/fixtures/wp6/alternate');
const labels = [
  'unchanged',
  'verify-bytes',
  'wrong-stage-package',
  'false-install-digest',
  'missing-test-log',
  'duplicate-command',
  'wrong-status',
  'different-verified-source',
  'inventory-missing-cli',
  'verify-was-version',
  'single-pack',
  'wrong-tree',
  'lifecycle-failed',
  'same-pack-cwd',
  'wrong-build',
  'unrelated-ci-error',
  'duplicate-lifecycle-check',
  'contradictory-readback'
];
const results = [];
for (const label of labels) {
  const destination = join(out, label);
  mkdirSync(destination);
  for (const name of [
    'wp6/summary.json',
    'wp6/commands.json',
    'wp6/lifecycle/qualification.json',
    'wp6/lifecycle/consumer/package-lock.json',
    'wp6/lifecycle/commands.json',
    'wp6/archives',
    'wp6/rollback',
    'wp6/logs',
    'wp5r'
  ])
    cpSync(join(gate, name), join(destination, name), { recursive: true });
  const summaryPath = join(destination, 'wp6/summary.json');
  const commandsPath = join(destination, 'wp6/commands.json');
  const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
  const commands = JSON.parse(readFileSync(commandsPath, 'utf8'));
  if (label === 'verify-bytes')
    writeFileSync(join(destination, 'wp6/rollback/initial/verify.json'), '{}\n');
  if (label === 'wrong-stage-package') summary.stages[0].package = summary.forwardFixture.sha256;
  if (label === 'false-install-digest')
    for (const index of [0, 2]) summary.stages[index].installedIntegrity = '0'.repeat(64);
  if (label === 'missing-test-log') rmSync(join(destination, 'wp6/logs/archive-tests.stdout'));
  if (label === 'duplicate-command') commands[0] = commands[1];
  if (label === 'wrong-status') {
    commands[0].allowed = [1];
    commands[0].exit = 1;
  }
  const rollback = join(destination, 'wp6/rollback');
  const logs = join(destination, 'wp6/logs');
  const lifecyclePath = join(destination, 'wp6/lifecycle/qualification.json');
  const lifecycle = JSON.parse(readFileSync(lifecyclePath, 'utf8'));
  const stage = summary.stages[0];
  const saveStage = () =>
    writeFileSync(join(rollback, stage.stage + '.json'), JSON.stringify(stage));
  if (label === 'different-verified-source') {
    const scan = JSON.parse(readFileSync(join(rollback, 'initial/scan.json'), 'utf8'));
    const other = JSON.parse(readFileSync(join(alternate, 'verify.json'), 'utf8'));
    assert.equal(scan.packageLockDigest, fileSha256(join(alternate, 'package-lock.json')));
    assert.equal(scan.packageLockDigest, other.packageLockDigest);
    assert.notEqual(scan.identity.sourceDigest, other.identity.sourceDigest);
    for (const [extension, key] of [
      ['json', 'verifySha256'],
      ['sarif', 'verifySarifSha256']
    ]) {
      const source = join(alternate, 'verify.' + extension);
      cpSync(source, join(rollback, 'initial/verify.' + extension));
      stage.behavior[key] = fileSha256(source);
    }
    for (const action of ['verify', 'read-verify'])
      for (const suffix of ['stdout', 'stderr'])
        cpSync(
          join(alternate, action + '.' + suffix),
          join(logs, 'initial-' + action + '.' + suffix)
        );
    saveStage();
  }
  if (label === 'inventory-missing-cli') {
    for (const index of [0, 2]) {
      const current = summary.stages[index];
      const path = join(rollback, current.stage + '-installed.json');
      const installed = JSON.parse(readFileSync(path, 'utf8'));
      const cli = installed.entries.findIndex((entry) => entry.path === 'dist/src/cli.js');
      assert.ok(cli >= 0);
      installed.entries[cli] = installed.entries.find((entry) => entry.path === 'README.md');
      assert.equal(new Set(installed.entries.map((entry) => entry.path)).size, 53);
      current.installedIntegrity = installed.installedIntegrity = sha256(
        JSON.stringify(installed.entries)
      );
      writeFileSync(path, JSON.stringify(installed));
      writeFileSync(join(rollback, current.stage + '.json'), JSON.stringify(current));
    }
  }
  if (label === 'verify-was-version') {
    const verify = commands.find((command) => command.name === 'initial-verify');
    const version = commands.find((command) => command.name === 'initial-version');
    verify.command = version.command;
    cpSync(join(logs, 'initial-version.stdout'), join(logs, 'initial-verify.stdout'));
  }
  if (label === 'single-pack') {
    rmSync(join(destination, 'wp6', summary.package.evidence.second));
    summary.package.evidence.second = summary.package.evidence.first;
  }
  if (label === 'wrong-tree') {
    summary.tree = lifecycle.producer.tree = '0'.repeat(40);
  }
  if (label === 'lifecycle-failed') lifecycle.completed = false;
  if (label === 'same-pack-cwd') {
    const first = commands.find((command) => command.name === 'first-pack');
    const second = commands.find(
      (command) => command.name === "second buyer's much longer root-pack"
    );
    second.cwd = first.cwd;
    second.command = first.command;
  }
  if (label === 'wrong-build') {
    const build = commands.find((command) => command.name === 'first-build');
    build.command = commands.find((command) => command.name === 'npm-version').command;
    for (const suffix of ['stdout', 'stderr'])
      cpSync(join(logs, 'npm-version.' + suffix), join(logs, 'first-build.' + suffix));
  }
  if (label === 'unrelated-ci-error')
    writeFileSync(
      join(logs, 'native-stale-lock.stderr'),
      'npm error code EACCES\nnpm error permission denied while creating node_modules\n'
    );
  if (label === 'duplicate-lifecycle-check') {
    assert.equal(new Set(lifecycle.negativeControls.map((control) => control.id)).size, 25);
    lifecycle.negativeControls[1] = lifecycle.negativeControls[0];
  }
  if (label === 'contradictory-readback') {
    const path = join(logs, 'initial-read-verify.stdout');
    const projection = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(projection.recordedAuthoritative, true);
    projection.recordedAuthoritative = false;
    writeFileSync(path, JSON.stringify(projection));
  }
  if (
    [
      'wrong-stage-package',
      'false-install-digest',
      'different-verified-source',
      'inventory-missing-cli',
      'single-pack',
      'wrong-tree'
    ].includes(label)
  )
    writeFileSync(summaryPath, JSON.stringify(summary));
  if (['wrong-tree', 'lifecycle-failed', 'duplicate-lifecycle-check'].includes(label))
    writeFileSync(lifecyclePath, JSON.stringify(lifecycle));
  if (
    [
      'duplicate-command',
      'wrong-status',
      'verify-was-version',
      'same-pack-cwd',
      'wrong-build'
    ].includes(label)
  )
    writeFileSync(commandsPath, JSON.stringify(commands));
  const result = spawnSync(process.execPath, [validate, destination], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 30000
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, label);
  assert.equal(result.status, label === 'unchanged' ? 0 : 1, label);
  if (label === 'different-verified-source')
    assert.match(result.stderr, /Unexpected consumer sources/);
  const record = {
    label,
    exit: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr
  };
  results.push(record);
  writeFileSync(join(destination, 'validation.json'), JSON.stringify(record, null, 2) + '\n');
}
assert.equal(results[0].exit, 0);
assert.deepEqual(
  results
    .slice(1)
    .filter((result) => result.exit === 0)
    .map((result) => result.label),
  []
);
writeFileSync(join(out, 'summary.json'), JSON.stringify({ cases: results }, null, 2) + '\n');
console.log(JSON.stringify({ unchanged: 0, counterfeitRejected: results.length - 1 }));
