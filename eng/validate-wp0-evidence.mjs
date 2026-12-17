import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

const validateTapStream = (lines, expected, streamIndex) => {
  const label = `TAP stream ${streamIndex + 1}`;
  const plans = lines.filter((line) => line.startsWith('1..'));
  assert.deepEqual(plans, [`1..${expected}`], `${label}: plan`);
  const results = lines.filter((line) => /^(?:ok|not ok)(?:\s|$)/.test(line));
  assert.equal(results.length, expected, `${label}: numbered result count`);
  results.forEach((line, index) => {
    assert.match(line, new RegExp(`^ok ${index + 1} - .+`), `${label}: result ${index + 1}`);
  });
  const subtests = lines.filter((line) => line.startsWith('# Subtest:'));
  assert.equal(subtests.length, expected, `${label}: subtest count`);
  const expectedSummary = {
    tests: expected,
    suites: 0,
    pass: expected,
    fail: 0,
    cancelled: 0,
    skipped: 0,
    todo: 0
  };
  for (const [field, value] of Object.entries(expectedSummary)) {
    const summaries = lines.filter((line) => line.startsWith(`# ${field}`));
    assert.deepEqual(summaries, [`# ${field} ${value}`], `${label}: ${field} summary`);
  }
  const durations = lines.filter((line) => line.startsWith('# duration_ms'));
  assert.equal(durations.length, 1, `${label}: duration summary count`);
  assert.match(durations[0], /^# duration_ms \d+(?:\.\d+)?$/, `${label}: duration summary`);
};

const validateTap = (file, expectedArgument) => {
  const expected = expectedArgument.split(',').map((value) => Number(value));
  assert.ok(
    expected.length > 0 && expected.every((value) => Number.isSafeInteger(value) && value > 0)
  );
  const lines = readFileSync(file, 'utf8').split('\n');
  const headerIndices = [];
  lines.forEach((line, index) => {
    if (line.startsWith('TAP version')) {
      assert.equal(line, 'TAP version 13', `Unsupported TAP header at line ${index + 1}`);
      headerIndices.push(index);
    }
  });
  assert.equal(headerIndices.length, expected.length, `${file}: TAP stream count`);
  const outsideStream = lines.slice(0, headerIndices[0]);
  for (const line of outsideStream) {
    assert.doesNotMatch(
      line,
      /^(?:1\.\.|# (?:tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b)/,
      `${file}: TAP plan or summary outside a stream`
    );
  }
  headerIndices.forEach((header, streamIndex) => {
    const end = headerIndices[streamIndex + 1] ?? lines.length;
    validateTapStream(lines.slice(header + 1, end), expected[streamIndex], streamIndex);
  });
};

const expectedCleanPaths = ['src/adapters/decode.ts', 'src/domain/order.ts'];
const expectedSelfPaths = ['src/canonical.ts', 'src/catalog.ts', 'src/model.ts'];

const validateCommon = (receipt, mode) => {
  assert.equal(receipt.schemaVersion, 'ts-assay-receipt/0.1');
  assert.equal(receipt.mode, mode);
  assert.equal(receipt.projectConfig.complete, true);
  assert.equal(receipt.scope.complete, true);
  assert.equal(typeof receipt.candidate.sourceContentDigest, 'string');
  assert.equal(typeof receipt.packageLockDigest, 'string');
};

const validateCommands = (receipt, expected, status) => {
  assert.deepEqual(
    receipt.requiredCommands.map((command) => command.command),
    expected
  );
  for (const command of receipt.requiredCommands) {
    assert.equal(command.status, status);
    assert.equal(command.exitCode, status === 'passed' ? 0 : null);
    assert.equal(typeof command.outputDigest === 'string', status === 'passed');
  }
};

const validateCleanScan = (receipt) => {
  validateCommon(receipt, 'scan');
  assert.deepEqual(receipt.verdict, {
    kind: 'Inconclusive',
    reason: 'scan does not execute required command evidence.'
  });
  assert.equal(receipt.authoritative, false);
  assert.deepEqual(receipt.scope.scannedPaths, expectedCleanPaths);
  assert.deepEqual(receipt.findings, []);
  validateCommands(receipt, ['node -e "process.exit(0)"'], 'not-run');
};

const validateCleanVerify = (receipt) => {
  validateCommon(receipt, 'verify');
  assert.deepEqual(receipt.verdict, { kind: 'Pass' });
  assert.equal(receipt.authoritative, true);
  assert.deepEqual(receipt.scope.scannedPaths, expectedCleanPaths);
  assert.deepEqual(receipt.findings, []);
  validateCommands(receipt, ['node -e "process.exit(0)"'], 'passed');
};

const validateViolating = (receipt) => {
  validateCommon(receipt, 'scan');
  assert.equal(receipt.verdict.kind, 'Fail');
  assert.equal(receipt.authoritative, false);
  assert.deepEqual(receipt.scope.scannedPaths, ['src/domain/value.ts']);
  assert.ok(
    receipt.findings.some(
      (finding) => finding.ruleId === 'TSA-B02' && finding.severity === 'error' && !finding.baseline
    )
  );
  assert.equal(receipt.verdict.findings.length > 0, true);
  validateCommands(receipt, ['node -e "process.exit(0)"'], 'not-run');
};

const validateSelf = (receipt) => {
  validateCommon(receipt, 'verify');
  assert.deepEqual(receipt.verdict, { kind: 'Pass' });
  assert.equal(receipt.authoritative, true);
  assert.deepEqual(receipt.scope.scannedPaths, expectedSelfPaths);
  assert.deepEqual(receipt.scope.domainPaths, ['src/model.ts']);
  assert.deepEqual(receipt.scope.boundaryPaths, ['src/canonical.ts', 'src/catalog.ts']);
  assert.equal(receipt.findings.length, 1);
  assert.deepEqual(
    {
      ruleId: receipt.findings[0].ruleId,
      severity: receipt.findings[0].severity,
      path: receipt.findings[0].path
    },
    { ruleId: 'TSA-B03', severity: 'warning', path: 'src/canonical.ts' }
  );
  validateCommands(
    receipt,
    ['npm run test:lifecycle', 'npm run test:playground', 'npm run typecheck', 'npm test'],
    'passed'
  );
};

const validateSarif = (report, expectedRuleIds) => {
  assert.equal(report.version, '2.1.0');
  assert.equal(report.runs.length, 1);
  assert.deepEqual(
    report.runs[0].results.map((result) => result.ruleId),
    expectedRuleIds
  );
};

const validateReceipts = (output) => {
  const cleanA = readJson(join(output, 'clean-scan-a.json'));
  const cleanB = readJson(join(output, 'clean-scan-b.json'));
  validateCleanScan(cleanA);
  validateCleanScan(cleanB);
  validateCleanVerify(readJson(join(output, 'clean-verify.json')));
  validateViolating(readJson(join(output, 'violating-scan.json')));
  validateSelf(readJson(join(output, 'self-verify.json')));
  validateSarif(readJson(join(output, 'clean-scan-a.sarif')), []);
  validateSarif(readJson(join(output, 'clean-scan-b.sarif')), []);
  validateSarif(readJson(join(output, 'clean-verify.sarif')), []);
  validateSarif(readJson(join(output, 'violating-scan.sarif')), ['TSA-B02']);
  validateSarif(readJson(join(output, 'self-verify.sarif')), ['TSA-B03']);
};

const [mode, ...arguments_] = process.argv.slice(2);
if (mode === 'tap' && arguments_.length === 2) {
  validateTap(arguments_[0], arguments_[1]);
} else if (mode === 'receipts' && arguments_.length === 1) {
  validateReceipts(arguments_[0]);
} else {
  throw new Error(
    'Usage: validate-wp0-evidence.mjs tap <log> <comma-separated-counts> | receipts <output-directory>'
  );
}
