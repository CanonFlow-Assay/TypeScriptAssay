import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson, sha256 } from '../dist/src/canonical.js';
import { readReceipt } from '../dist/src/receipt.js';
import { project, clock, write } from './wp5-project.mjs';
import { observe } from './wp5-observe.mjs';

function checkSources(receipt, root, count) {
  const { identity, scope, findings } = receipt;
  assert.equal(receipt.generatedAt, clock);
  assert.equal(identity.complete, true);
  assert.equal(scope.complete, true);
  assert.equal(scope.scannedPaths.length, count);
  assert.equal(scope.domainPaths.length, count - 1);
  assert.deepEqual(scope.boundaryPaths, ['src/boundary/edge.ts']);
  assert.equal(identity.sources.length, count);
  const needed = new Set(['src/boundary/edge.ts']);
  const warnings = new Set();
  for (let i = 0; i < count - 1; i++) {
    const name = 'src/domain/unit' + i + '.ts';
    needed.add(name);
    if (i % 64 === 0) warnings.add(name);
  }
  for (const item of identity.sources) {
    assert.equal(needed.delete(item.path), true);
    const raw = readFileSync(join(root, item.path));
    assert.equal(item.digest, sha256(raw));
    assert.equal(item.byteLength, raw.length);
  }
  assert.equal(needed.size, 0);
  for (const f of findings) {
    assert.equal(warnings.delete(f.path), true);
    assert.equal(f.ruleId, 'TSA-B03');
    assert.equal(f.severity, 'warning');
    assert.equal(f.baseline, false);
    assert.equal(f.line, 1);
    assert.equal(f.column, 51);
    assert.equal(f.fingerprint, sha256([f.ruleId, f.path, f.line, f.column, f.message].join('\0')));
  }
  assert.equal(warnings.size, 0);
}

// Strict readback already verifies raw captures, command projections, identity
// digests and SARIF. Name each legitimate source of live variation explicitly.
function stableExecution(receipt, ids, changes) {
  const view = structuredClone(receipt);
  changes.push({ field: 'identity.digest', value: view.identity.digest });
  delete view.identity.digest;
  assert.deepEqual(
    view.requiredCommands.map((c) => c.command),
    ['compile', 'arithmetic']
  );
  for (const command of view.requiredCommands) {
    const { capture, report } = command.execution;
    assert.equal(command.status, 'passed');
    assert.equal(capture.termination, 'exited');
    assert.equal(capture.stderr, '');
    assert.equal(ids.has(capture.runId), false);
    ids.add(capture.runId);
    const { runId, startedAt, finishedAt, durationMs } = capture;
    const observed = { command: command.command, runId, startedAt, finishedAt, durationMs };
    if (command.command === 'arithmetic') {
      assert.equal(report.runId, runId);
      assert.equal(report.passed, 2);
      assert.deepEqual(
        report.tests.map((t) => t.name),
        ['first module preserves zero', 'last module adds the expected offset']
      );
      delete report.runId;
      const tap = Buffer.from(capture.stdout, 'base64').toString('utf8');
      assert.equal(tap.split(runId).length, 2);
      const durations = [...tap.matchAll(/^(  duration_ms: |# duration_ms )(\d+(?:\.\d+)?)$/gm)];
      assert.equal(durations.length, 3);
      observed.tapDurations = durations.map((m) => m[2]);
      observed.outputDigest = command.outputDigest;
      delete command.outputDigest;
      capture.stdout = tap
        .replace('# ts-assay ' + runId + ' ', '# ts-assay <run> ')
        .replace(/^(  duration_ms: |# duration_ms )\d+(?:\.\d+)?$/gm, '$1<time>');
    } else assert.equal(capture.stdout, '');
    changes.push(observed);
    for (const key of ['startedAt', 'finishedAt', 'durationMs', 'runId']) delete capture[key];
  }
  return canonicalJson(view);
}

async function workload(work, results, limits, count) {
  const roots = [
    project(join(work, String(count), 'a'), count),
    project(join(work, String(count), "Buyers' projects", 'a much longer path'), count)
  ];
  const ids = new Set();
  const observations = [];
  const reference = new Map();
  const execute = async (index, label, width = 1, mode = 'verify') => {
    const root = roots[index],
      out = join(results, count + '-' + label);
    const run = await observe({ root, out, limits, width, mode });
    assert.deepEqual(run.issues, [], out);
    assert.equal(run.input.sources, count);
    assert.equal(run.input.files, count + 5);
    assert.equal(run.exit, mode === 'verify' ? 0 : 2);
    assert.equal(run.complete, mode === 'verify');
    assert.equal(run.verdict, mode === 'verify' ? 'Pass' : 'Inconclusive');
    const raw = readFileSync(join(out, 'receipt.json'));
    const sarif = readFileSync(join(out, 'receipt.sarif'));
    const receipt = readReceipt(raw);
    assert.equal(raw.toString('utf8'), canonicalJson(receipt));
    checkSources(receipt, root, count);
    const changes = [];
    const comparison =
      mode === 'verify' ? stableExecution(receipt, ids, changes) : raw.toString('utf8');
    if (mode === 'verify') {
      for (const cmd of receipt.requiredCommands) {
        assert.ok(
          run.groups.some((g) => g.endsWith('/ts-assay-' + cmd.execution.capture.runId + '.scope')),
          'unobserved command scope'
        );
      }
    }
    const observed = {
      label,
      root,
      mode,
      source: receipt.identity.sourceDigest,
      findings: receipt.findingsDigest,
      scanned: receipt.scope.scannedPaths.length,
      coverage: sha256(canonicalJson(receipt.scope)),
      raw: sha256(raw),
      stable: sha256(comparison),
      sarif: sha256(sarif),
      changes
    };
    write(join(out, 'comparison.json'), observed);
    const baseline = reference.get(mode);
    if (baseline) {
      assert.ok(baseline.sarif.equals(sarif), label + ' SARIF changed');
      assert.ok(
        baseline.comparison === comparison,
        label + ' JSON changed outside execution fields'
      );
    } else reference.set(mode, { comparison, sarif });
    observations.push(observed);
    return run;
  };
  const runs = [];
  for (const [index, label] of [
    [0, 'cold'],
    [0, 'warm'],
    [1, 'fresh-long']
  ])
    runs.push(await execute(index, label));
  const pair = await Promise.allSettled([execute(0, 'parallel-a', 2), execute(1, 'parallel-b', 2)]);
  for (const outcome of pair) {
    if (outcome.status === 'rejected') throw outcome.reason;
    runs.push(outcome.value);
  }
  for (const [index, label] of [
    [0, 'scan'],
    [0, 'scan-repeat'],
    [1, 'scan-long']
  ])
    runs.push(await execute(index, label, 1, 'scan'));
  for (const key of ['source', 'findings', 'coverage'])
    assert.equal(new Set(observations.map((r) => r[key])).size, 1, key);
  assert.equal(ids.size, 10);
  return { count, runs, observations };
}

export async function matrix(work, results, limits) {
  const measured = [];
  for (const count of [128, 1024]) measured.push(await workload(work, results, limits, count));
  return measured;
}
