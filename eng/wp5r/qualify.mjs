// Kimi's review #113 probes, with strict readback and additional collision controls.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../../dist/src/canonical.js';
import { readReceipt } from '../../dist/src/receipt.js';
import { clock, project, write } from '../wp5-project.mjs';

const hooks = dirname(fileURLToPath(import.meta.url));
const repo = resolve(hooks, '../..');
assert.equal(process.argv.length, 3, 'provide a fresh external evidence directory');
const out = resolve(process.argv[2]);
assert.ok(out !== repo && !out.startsWith(repo + sep));
mkdirSync(out);
const scratch = mkdtempSync(join(tmpdir(), 'wp5r-'));

const removeProject = `const fs=require('node:fs'),path=require('node:path');
const root=process.cwd(),saved=path.join(path.dirname(root),'saved');
if(path.basename(root)!=='project'||JSON.parse(fs.readFileSync('package.json')).name!=='wp5-load')throw Error('fixture only');
fs.mkdirSync(saved);
for(const name of fs.readdirSync(root))fs.renameSync(path.join(root,name),path.join(saved,name));
fs.rmdirSync(root);
const {TS_ASSAY_RUN_ID:runId,TS_ASSAY_SOURCE_DIGEST:sourceDigest}=process.env;
console.log(JSON.stringify({schemaVersion:'ts-assay-tests/0.1',runId,sourceDigest,tests:[{name:'control',status:'passed'}]}));`;
const command = {
  kind: 'test',
  id: 'remove-project',
  executable: 'node',
  args: ['-e', removeProject],
  timeoutMs: 10000,
  format: 'native',
  expectedTests: 1
};

function exercise(scenario) {
  const armed = scenario === 'armed';
  const finish = armed || scenario === 'disarmed';
  const inject = ['collision', 'replacement', 'short-write'].includes(scenario);
  const root = project(join(scratch, scenario), finish ? 128 : 16, finish ? undefined : [command]);
  const folder = join(out, scenario);
  const json = join(folder, 'json/receipt.json');
  const sarif = join(folder, 'sarif/receipt.sarif');
  const trace = join(folder, 'trace');
  mkdirSync(dirname(json), { recursive: true });
  mkdirSync(dirname(sarif));
  const hook = finish ? 'signal-at-finish.mjs' : inject ? 'between-writes.mjs' : undefined;
  const args = [
    ...(hook ? ['--import', join(hooks, hook)] : []),
    join(repo, 'dist/src/cli.js'),
    'verify',
    root,
    '--json',
    json,
    '--sarif',
    sarif,
    '--clock',
    clock
  ];
  const settings = {
    PATH: join(repo, 'node_modules/.bin') + ':' + process.env.PATH,
    WP5_FINISH_TRACE: trace,
    WP5_FINISH_ARMED: armed ? '1' : '0',
    PAIR_MODE: scenario,
    PAIR_JSON: json,
    PAIR_SARIF: sarif,
    PAIR_TRACE: trace
  };
  let result;
  try {
    if (scenario === 'json-readonly') chmodSync(dirname(json), 0o555);
    if (scenario === 'sarif-readonly') chmodSync(dirname(sarif), 0o555);
    result = spawnSync(process.execPath, args, {
      cwd: repo,
      env: { ...process.env, ...settings },
      encoding: 'utf8',
      timeout: 30000
    });
  } finally {
    chmodSync(dirname(json), 0o755);
    chmodSync(dirname(sarif), 0o755);
  }
  const { pid, status, signal, stdout, stderr } = result;
  write(join(folder, 'result.json'), {
    scenario,
    pid,
    status,
    signal,
    stdout,
    stderr,
    executable: process.execPath,
    args,
    settings,
    jsonExists: existsSync(json),
    sarifExists: existsSync(sarif)
  });
  assert.ifError(result.error);
  assert.equal(signal, null);
  if (!finish) assert.equal(existsSync(root), false);
  if (!finish && scenario !== 'both-writable') {
    assert.equal(status, 3);
    assert.match(stdout, /verdict: ToolFailure\nauthoritative: false/);
    if (inject) {
      const partial = scenario === 'short-write' ? 'partial JSON\n' : '';
      assert.equal(readFileSync(trace, 'utf8'), 'SARIF written\n' + partial);
    }
    const contents = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
    assert.equal(
      contents(json),
      ['collision', 'replacement'].includes(scenario) ? 'collision' : null
    );
    assert.equal(contents(sarif), scenario === 'replacement' ? 'replacement' : null);
    return;
  }
  const r = readReceipt(readFileSync(json));
  assert.equal(r.artifacts.sarifDigest, sha256(readFileSync(sarif)));
  assert.equal(r.authoritative, scenario === 'disarmed');
  assert.equal(status, r.authoritative ? 0 : 2);
  assert.equal(r.verdict.kind, r.authoritative ? 'Pass' : 'Inconclusive');
  assert.equal(r.decisionInputs.inputsFresh, finish);
  assert.equal(r.scope.scannedPaths.length, finish ? 128 : 16);
  assert.deepEqual(
    r.requiredCommands.map((c) => [c.command, c.status]),
    finish
      ? [
          ['compile', 'passed'],
          ['arithmetic', 'passed']
        ]
      : [['remove-project', 'passed']]
  );
  assert.equal(r.requiredCommands.at(-1).execution.report.passed, finish ? 2 : 1);
  assert.equal(r.decisionInputs.analysisCancelled, armed ? true : undefined);
  if (armed) {
    const sent = JSON.parse(readFileSync(trace, 'utf8'));
    assert.equal(sent.pid, pid);
    assert.equal(sent.count, 2);
    assert.match(sent.stack, /\n\s+at finish \(/);
    assert.match(r.verdict.reason, /cancelled/);
  } else assert.equal(existsSync(trace), false);
}

const cases = [
  'disarmed',
  'armed',
  'both-writable',
  'json-readonly',
  'sarif-readonly',
  'collision',
  'replacement',
  'short-write'
];
const failed = [];
try {
  for (const scenario of cases) {
    try {
      exercise(scenario);
      console.log('PASS', scenario);
    } catch (error) {
      failed.push(scenario);
      console.error(scenario, error);
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
write(join(out, 'summary.json'), { cases, failed });
assert.deepEqual(failed, []);
