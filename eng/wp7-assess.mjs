// Run only against the reviewed commits. Their build and test programs are trusted.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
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

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(repo, 'dist/src/cli.js');
const node = process.execPath;
const clock = '2026-12-14T00:00:00.000Z';
const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
const save = (p, value) => writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
const digest = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const inputs = load(join(repo, 'eng/wp7-projects.json'));
assert.equal(
  process.argv.length,
  4,
  'Usage: node eng/wp7-assess.mjs <Developer root> <fresh evidence directory>'
);
const developer = realpathSync(process.argv[2]);
const output = join(
  realpathSync(dirname(resolve(process.argv[3]))),
  resolve(process.argv[3]).split(sep).at(-1)
);
assert.ok(output !== repo && !output.startsWith(repo + sep));
assert.equal(process.version, 'v20.20.2');
mkdirSync(output);
const environment = {
  ...process.env,
  npm_config_offline: 'true',
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  npm_config_update_notifier: 'false'
};

function run(label, cwd, command, allowed = [0], input = undefined) {
  const r = spawnSync(command[0], command.slice(1), {
    cwd,
    env: environment,
    input,
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180000
  });
  const prefix = join(output, label);
  if (!label.endsWith('-archive')) writeFileSync(prefix + '.stdout', r.stdout ?? '');
  writeFileSync(prefix + '.stderr', r.stderr ?? '');
  appendFileSync(
    join(output, 'commands.jsonl'),
    JSON.stringify({
      label,
      cwd,
      command,
      exit: r.status,
      signal: r.signal,
      error: r.error?.message ?? null,
      stdoutSha256: createHash('sha256')
        .update(r.stdout ?? '')
        .digest('hex')
    }) + '\n'
  );
  assert.ok(
    !r.error && !r.signal && allowed.includes(r.status),
    label + ' failed. See ' + prefix + '.stderr'
  );
  return r;
}

function stage(pin, work, label, bytes) {
  const dir = join(work, label);
  mkdirSync(dir);
  run(label + '-extract', dir, ['tar', '-xf', '-'], [0], bytes);
  const config = join(dir, '.tsassay.json');
  const adapter = join(repo, 'eng/wp7-tap.mjs');
  const reporter = 'wp7-tap-' + digest(adapter) + '.mjs';
  writeFileSync(join(dir, reporter), readFileSync(adapter), { flag: 'wx' });
  const base = pin.policy ?? load(config);
  const policy = {
    ...base,
    schemaVersion: 'ts-assay-policy/0.2',
    requiredCommands: [
      {
        id: 'compiler',
        kind: 'check',
        executable: 'node',
        args: ['node_modules/typescript/bin/tsc', '--noEmit'],
        timeoutMs: 60000
      },
      { id: 'build', kind: 'check', executable: 'npm', args: ['run', 'build'], timeoutMs: 60000 },
      {
        id: 'suite',
        kind: 'test',
        executable: 'node',
        args: ['--test', '--test-reporter=./' + reporter, ...pin.tests],
        format: 'tap',
        expectedTests: pin.testCount,
        timeoutMs: 120000
      }
    ]
  };
  if (!pin.policy) save(join(output, label + '-original-policy.json'), base);
  save(config, policy);
  save(join(output, label + '-policy.json'), policy);
  const before = digest(join(dir, 'package-lock.json'));
  run(label + '-install', dir, ['npm', 'ci', '--offline', '--ignore-scripts']);
  if (pin.name === 'design')
    run(label + '-patch', dir, [node, 'node_modules/patch-package/index.js', '--error-on-fail']);
  assert.equal(digest(join(dir, 'package-lock.json')), before);
  assert.equal(load(join(dir, 'node_modules/typescript/package.json')).version, '5.7.3');
  run(label + '-doctor', dir, [node, cli, 'doctor', '.']);
  return dir;
}

function assess(dir, label, mode, files) {
  const out = join(output, label + '-' + mode);
  const json = out + '.json',
    sarif = out + '.sarif';
  const cmd = [node, cli, mode, '.', '--clock', clock, '--json', json, '--sarif', sarif];
  const r = run(label + '-' + mode, dir, cmd, mode === 'verify' ? [0, 1] : [1, 2]);
  const d = load(json);
  assert.equal(d.mode, mode);
  assert.equal(d.verdict.kind, ['Pass', 'Fail', 'Inconclusive'][r.status]);
  assert.equal(d.authoritative, mode === 'verify' && r.status === 0);
  assert.equal(d.identity.complete, true);
  assert.equal(d.scope.complete, true);
  assert.deepEqual([...d.scope.scannedPaths].sort(), files);
  const sources = d.identity.sources.filter((item) => item.disposition === 'analyzed');
  assert.deepEqual(sources.map((item) => item.path).sort(), files);
  for (const f of sources) assert.equal(f.digest, digest(join(dir, f.path)));
  assert.equal(d.identity.policy.rawDigest, digest(join(dir, '.tsassay.json')));
  assert.equal(d.packageLockDigest, digest(join(dir, 'package-lock.json')));
  assert.equal(d.artifacts.sarifDigest, digest(sarif));
  const results = load(sarif).runs[0].results;
  assert.equal(results.length, d.findings.length);
  for (const [index, row] of results.entries()) {
    const finding = d.findings[index];
    const location = row.locations[0].physicalLocation;
    assert.equal(row.ruleId, finding.ruleId);
    assert.equal(row.partialFingerprints['ts-assay/v0.1'], finding.fingerprint);
    assert.equal(location.artifactLocation.uri, finding.path);
    assert.equal(location.region.startLine, finding.line);
    assert.equal(location.region.startColumn, finding.column);
  }
  const replay = run(label + '-read-' + mode, dir, [node, cli, 'read', json], [r.status]);
  const projection = JSON.parse(replay.stdout.toString());
  assert.equal(projection.complianceClaim, false);
  assert.equal(projection.recordedAuthoritative, d.authoritative);
  assert.deepEqual(projection.verdict, d.verdict);
  return d;
}

function project(pin, work) {
  const source = join(developer, pin.path);
  const git = (id, ...args) => run(pin.name + '-' + id, source, ['git', ...args]).stdout;
  assert.equal(
    git('tree', 'rev-parse', pin.commit + '^{tree}')
      .toString()
      .trim(),
    pin.tree
  );
  const paths = git('files', 'ls-tree', '-r', '--name-only', pin.commit)
    .toString()
    .trim()
    .split('\n');
  const files = paths
    .filter((path) => /\.tsx?$/.test(path) && !(pin.name === 'ste' && path.startsWith('native/')))
    .sort();
  assert.equal(files.length, pin.scopeSize);
  const bytes = git('archive', 'archive', '--format=tar', pin.commit);
  const short = pin.name + '-a';
  const long = pin.name + " buyer's longer checkout";
  const first = stage(pin, work, short, bytes);
  const second = stage(pin, work, long, bytes);
  const scan = assess(first, short, 'scan', files);
  assess(second, long, 'scan', files);
  for (const ext of ['.json', '.sarif']) {
    assert.equal(
      digest(join(output, short + '-scan' + ext)),
      digest(join(output, long + '-scan' + ext))
    );
  }
  const verify = assess(first, short, 'verify', files);
  assert.deepEqual(
    {
      sourceDigest: verify.identity.sourceDigest,
      findingsDigest: verify.findingsDigest,
      verdict: verify.verdict.kind,
      count: verify.findings.length
    },
    pin.replay
  );
  assert.equal(verify.identity.sourceDigest, scan.identity.sourceDigest);
  assert.deepEqual(verify.findings, scan.findings);
  assert.deepEqual(
    verify.requiredCommands.map((c) => c.command),
    ['compiler', 'build', 'suite']
  );
  for (const c of verify.requiredCommands) {
    assert.equal(c.status, 'passed');
    assert.equal(c.exitCode, 0);
    const { capture } = c.execution;
    assert.equal(capture.termination, 'exited');
    assert.equal(capture.sourceDigest, verify.identity.sourceDigest);
    for (const stream of ['stdout', 'stderr'])
      writeFileSync(
        join(output, pin.name + '-' + c.command + '.' + stream),
        Buffer.from(capture[stream], 'base64')
      );
  }
  const { capture, report } = verify.requiredCommands[2].execution;
  assert.equal(report.runId, capture.runId);
  assert.equal(report.sourceDigest, verify.identity.sourceDigest);
  assert.equal(report.tests.length, pin.testCount);
  assert.equal(report.passed, pin.testCount);
  const names = report.tests.map((test) => test.name).sort();
  assert.equal(createHash('sha256').update(JSON.stringify(names)).digest('hex'), pin.namesSha256);
  assert.equal(report.failed + report.skipped, 0);
  return {
    project: pin.name,
    commit: pin.commit,
    tree: pin.tree,
    sourceDigest: verify.identity.sourceDigest,
    policy: verify.identity.policy.rawDigest,
    lock: verify.packageLockDigest,
    scanned: files.length,
    passed: report.passed,
    scan: scan.verdict.kind,
    verify: verify.verdict.kind,
    authoritative: verify.authoritative,
    findings: verify.findings
  };
}

assert.deepEqual(
  inputs.map((pin) => pin.name),
  ['ux', 'design', 'ste']
);
run('producer', repo, ['git', 'log', '-1', '--format=%H %T']);
const work = mkdtempSync(join(tmpdir(), 'tsa-wp7-'));
const results = [];
try {
  for (const pin of inputs) {
    const result = project(pin, work);
    save(join(output, pin.name + '-result.json'), result);
    console.log(pin.name, result.verify, result.scanned, result.passed, result.findings.length);
    results.push(result);
  }
  save(join(output, 'summary.json'), results);
} finally {
  rmSync(work, { recursive: true, force: true });
}
