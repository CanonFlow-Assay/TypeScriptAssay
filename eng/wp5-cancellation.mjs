import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readReceipt } from '../dist/src/receipt.js';
import { sha256 } from '../dist/src/canonical.js';
import { project } from './wp5-project.mjs';
import { observe } from './wp5-observe.mjs';

export async function cancellation(work, results, limits) {
  const rows = [];
  for (const phase of [1, 3]) {
    const name = 'analysis-' + phase;
    const root = project(join(work, name), 128);
    const out = join(results, name);
    const trace = join(out, 'phase.jsonl');
    const run = await observe({
      root,
      out,
      limits,
      imports: [resolve('eng/wp5-interrupt.mjs')],
      env: { WP5_PHASE: String(phase), WP5_TRACE: trace }
    });
    const signals = readFileSync(trace, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((event) => event.send);
    assert.equal(signals.length, 1);
    assert.equal(signals[0].pid, run.pid);
    assert.equal(signals[0].count, phase);
    assert.ok(signals[0].bytes > 0);
    const r = readReceipt(readFileSync(join(out, 'receipt.json')));
    assert.equal(r.artifacts.sarifDigest, sha256(readFileSync(join(out, 'receipt.sarif'))));
    rows.push({ phase, run, r });
  }
  for (const { phase, run, r } of rows) {
    assert.deepEqual(run.issues, []);
    assert.equal(run.exit, 2, 'analysis ' + phase);
    assert.equal(run.complete, false);
    assert.equal(r.verdict.kind, 'Inconclusive');
    assert.equal(r.authoritative, false);
    if (phase === 1) {
      assert.equal(r.requiredCommands[0].execution.outcome, 'cancelled');
      assert.equal(r.requiredCommands[1].status, 'not-run');
    } else {
      assert.deepEqual(
        r.requiredCommands.map((c) => c.status),
        ['passed', 'passed']
      );
      assert.equal(r.decisionInputs.analysisCancelled, true);
      assert.match(r.verdict.reason, /cancelled/);
      const mutate = (change) =>
        assert.throws(() => readReceipt(JSON.stringify({ ...r, ...change })));
      mutate({ verdict: { kind: 'Pass' }, authoritative: true });
      for (const value of [false, undefined, 1, 'true'])
        mutate({ decisionInputs: { ...r.decisionInputs, analysisCancelled: value } });
    }
  }
}
