import assert from 'node:assert/strict';
import { tap } from 'node:test/reporters';

// Only the live Node test runner supplies the event stream. Pass every TAP row through.
export default async function* boundTap(events) {
  const { TS_ASSAY_RUN_ID: runId, TS_ASSAY_SOURCE_DIGEST: source } = process.env;
  assert.match(runId, /^[0-9a-f]{32}$/);
  assert.match(source, /^[0-9a-f]{64}$/);
  let first = true;
  for await (const chunk of tap(events)) {
    if (!first) {
      yield chunk;
      continue;
    }
    const header = 'TAP version 13\n';
    assert.ok(chunk.startsWith(header));
    yield header + '# ts-assay ' + runId + ' ' + source + '\n' + chunk.slice(header.length);
    first = false;
  }
  assert.equal(first, false);
}
