import { record, requireFact } from './commands.js';
import type { TestFormat } from './commands.js';
import { parseJson } from './json.js';

interface TestCase {
  readonly name: string;
  readonly status: 'passed' | 'failed' | 'skipped';
}
export interface TestReport {
  readonly runId: string;
  readonly sourceDigest: string;
  readonly tests: readonly TestCase[];
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
}

const report = (runId: unknown, sourceDigest: unknown, tests: readonly TestCase[]): TestReport => {
  requireFact(
    typeof runId === 'string' &&
      /^[0-9a-f]{32}$/.test(runId) &&
      typeof sourceDigest === 'string' &&
      /^[0-9a-f]{64}$/.test(sourceDigest),
    'Invalid test binding'
  );
  const names = tests.map((x) => x.name.trim());
  requireFact(
    !names.includes('') && new Set(names).size === tests.length,
    'Empty or duplicate test name'
  );
  const passed = tests.filter((x) => x.status === 'passed').length;
  const failed = tests.filter((x) => x.status === 'failed').length;
  return { runId, sourceDigest, tests, passed, failed, skipped: tests.length - passed - failed };
};

const native = (raw: string): TestReport => {
  const doc = parseJson(raw, 'native test report');
  requireFact(
    record(doc) &&
      Object.keys(doc).length === 4 &&
      doc.schemaVersion === 'ts-assay-tests/0.1' &&
      Array.isArray(doc.tests),
    'Invalid native report'
  );
  const tests = doc.tests.map((input: unknown): TestCase => {
    requireFact(record(input) && Object.keys(input).length === 2, 'Invalid test');
    const { name, status } = input;
    requireFact(
      typeof name === 'string' &&
        (status === 'passed' || status === 'failed' || status === 'skipped'),
      'Invalid test outcome'
    );
    return { name, status };
  });
  return report(doc.runId, doc.sourceDigest, tests);
};

// Single flat Node TAP 13 stream. Only the runner's diagnostic blocks are opaque.
const tap = (raw: string): TestReport => {
  const lines = raw.replaceAll('\r\n', '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  let i = 0;
  const take = () => lines[i++] ?? '';
  requireFact(take() === 'TAP version 13', 'Expected TAP version 13');
  const marker = /^# ts-assay ([0-9a-f]{32}) ([0-9a-f]{64})$/.exec(take());
  requireFact(marker !== null, 'Expected TAP binding');
  const tests: TestCase[] = [];
  while (lines[i]?.startsWith('# Subtest: ')) {
    const name = take().slice('# Subtest: '.length);
    requireFact(!/#[ \t]*(?:skip|todo)\b/i.test(name), 'Ambiguous TAP name');
    const result = take();
    const expected = `ok ${tests.length + 1} - ${name}`;
    const skip =
      result.startsWith(expected + ' # SKIP') &&
      /^ # SKIP(?: .*)?$/.test(result.slice(expected.length));
    requireFact(
      result === expected || result === 'not ' + expected || skip,
      'Invalid TAP ordinal or result'
    );
    tests.push({ name, status: skip ? 'skipped' : result === expected ? 'passed' : 'failed' });
    if (lines[i] === '  ---') {
      i++;
      requireFact(/^ {2}duration_ms: \d+(?:\.\d+)?$/.test(take()), 'Invalid TAP duration');
      if (result === 'not ' + expected) {
        while (lines[i]?.startsWith('  ') && lines[i] !== '  ...') {
          requireFact(
            !/^\s*(?:not ok\b|ok\b|TAP version|#|1\.\.|Bail out!|---)/.test(take()),
            'Nested TAP'
          );
        }
      }
      requireFact(take() === '  ...', 'Unclosed TAP diagnostics');
    }
  }
  const r = report(marker[1], marker[2], tests);
  const n = tests.length;
  for (const expected of [
    `1..${n}`,
    `# tests ${n}`,
    '# suites 0',
    `# pass ${r.passed}`,
    `# fail ${r.failed}`,
    '# cancelled 0',
    `# skipped ${r.skipped}`,
    '# todo 0'
  ]) {
    requireFact(take() === expected, 'Contradictory TAP plan or totals');
  }
  if (i < lines.length)
    requireFact(/^# duration_ms \d+(?:\.\d+)?$/.test(take()), 'Unexpected TAP output');
  requireFact(i === lines.length, 'Multiple TAP streams');
  return r;
};

// A deliberately small XML grammar. No DTD, external entities, nested suites,
// arbitrary attributes or recovery. Every accepted byte belongs to one token.
const junit = (raw: string): TestReport => {
  for (const c of raw)
    requireFact(
      (c >= ' ' || c === '\n' || c === '\t' || c === '\r') && c !== '\ufffe' && c !== '\uffff',
      'Invalid XML character'
    );
  let offset = 0;
  const consume = (pattern: RegExp): RegExpExecArray => {
    pattern.lastIndex = offset;
    const match = pattern.exec(raw);
    requireFact(match !== null, 'Invalid JUnit structure');
    offset = pattern.lastIndex;
    return match;
  };
  const marker = consume(
    /(?:<\?xml version="1\.0" encoding="UTF-8"\?>[ \t\r\n]*)?<!-- ts-assay ([a-f0-9]{32}) ([a-f0-9]{64}) -->[ \t\r\n]*/y
  );
  const open = (tag: 'testsuite' | 'testcase') => {
    consume(tag === 'testsuite' ? /<testsuite(?=[ \t\r\n])/y : /<testcase(?=[ \t\r\n])/y);
    const attrs = new Map<string, string>();
    while (true) {
      const token = consume(
        /(?:[ \t\r\n]*(\/?>)|[ \t\r\n]+([a-z]+)="((?:[^"<&]|&(?:amp|lt|gt|apos|quot);)*)")/y
      );
      if (token[1]) return { attrs, closed: token[1] === '/>' };
      const key = token[2],
        value = token[3];
      requireFact(
        key !== undefined && value !== undefined && !attrs.has(key),
        'Duplicate XML attribute'
      );
      attrs.set(
        key,
        value
          .replaceAll('&lt;', '<')
          .replaceAll('&gt;', '>')
          .replaceAll('&quot;', '"')
          .replaceAll('&apos;', "'")
          .replaceAll('&amp;', '&')
      );
    }
  };
  const suite = open('testsuite');
  const allowed = (attrs: ReadonlyMap<string, string>, keys: readonly string[]) =>
    [...attrs.keys()].every((key) => keys.includes(key));
  requireFact(
    !suite.closed && allowed(suite.attrs, ['name', 'tests', 'failures', 'errors', 'skipped']),
    'Expected one suite'
  );
  const tests: TestCase[] = [];
  let errors = 0;
  while (true) {
    const token = consume(/[ \t\r\n]*(?:(<\/testsuite>)|(?=<testcase[ \t\r\n]))/y);
    if (token[1]) break;
    const item = open('testcase');
    const name = item.attrs.get('name');
    requireFact(
      name !== undefined && allowed(item.attrs, ['classname', 'name']),
      'Expected a named testcase'
    );
    let status: TestCase['status'] = 'passed';
    if (!item.closed) {
      const child = consume(
        /[ \t\r\n]*(?:<\/testcase>|<(failure|error|skipped)(?:[ \t\r\n]+message="[^"<&]*")?[ \t\r\n]*(\/?>))/y
      );
      const type = child[1];
      if (type) {
        if (type === 'error') errors++;
        status = type === 'skipped' ? 'skipped' : 'failed';
        if (child[2] === '>') {
          const end = consume(
            /(?:[^<&\]]|\](?!\]>)|&(?:amp|lt|gt|apos|quot);)*<\/(failure|error|skipped)>/y
          );
          requireFact(end[1] === type, 'Mismatched JUnit status');
        }
        consume(/[ \t\r\n]*<\/testcase>/y);
      }
    }
    tests.push({ name, status });
  }
  requireFact(offset === raw.length || /^[ \t\r\n]*$/.test(raw.slice(offset)), 'Trailing XML');
  const r = report(marker[1], marker[2], tests);
  for (const [key, count] of Object.entries({
    tests: tests.length,
    failures: r.failed - errors,
    skipped: r.skipped,
    errors
  })) {
    requireFact(suite.attrs.get(key) === String(count), 'Contradictory JUnit totals');
  }
  return r;
};

export const decodeReport = (format: TestFormat, bytes: Uint8Array): TestReport => {
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  switch (format) {
    case 'native':
      return native(raw);
    case 'tap':
      return tap(raw);
    case 'junit':
      return junit(raw);
  }
};
