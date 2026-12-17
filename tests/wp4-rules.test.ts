import { strict as assert } from 'node:assert';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { canonicalJson } from '../src/canonical.js';
import { evaluate } from '../src/evidence.js';
import type { Finding, Receipt } from '../src/model.js';
import { loadPolicy } from '../src/policy.js';

const { TS_ASSAY_RUN_ID, TS_ASSAY_SOURCE_DIGEST } = process.env;
if (TS_ASSAY_RUN_ID && TS_ASSAY_SOURCE_DIGEST)
  console.log('ts-assay ' + TS_ASSAY_RUN_ID + ' ' + TS_ASSAY_SOURCE_DIGEST);

const clock = '2026-12-13T00:00:00.000Z';
const fixtureRoot = resolve('tests/fixtures/wp4');
type RuleId =
  | 'TSA-B01'
  | 'TSA-B02'
  | 'TSA-B03'
  | 'TSA-D01'
  | 'TSA-D02'
  | 'TSA-D03'
  | 'TSA-I01'
  | 'TSA-I02'
  | 'TSA-E01'
  | 'TSA-E02'
  | 'TSA-S01';
type ProjectName = 'qualification' | 'fulfillment' | 'registry';
type HeldOutName = 'fulfillment' | 'registry';
type FixtureKind = 'good' | 'bad';
const ruleIds: readonly RuleId[] = [
  'TSA-B01',
  'TSA-B02',
  'TSA-B03',
  'TSA-D01',
  'TSA-D02',
  'TSA-D03',
  'TSA-I01',
  'TSA-I02',
  'TSA-E01',
  'TSA-E02',
  'TSA-S01'
];
const heldOutNames: readonly HeldOutName[] = ['fulfillment', 'registry'];
const fixtureKinds: readonly FixtureKind[] = ['good', 'bad'];
const projectNames: readonly ProjectName[] = ['qualification', 'fulfillment', 'registry'];

interface ExpectedProject {
  readonly verdict: string;
  readonly toolFailures: readonly string[];
  readonly findings: readonly Finding[];
}

interface Expectations {
  readonly schemaVersion: string;
  readonly projects: Readonly<Record<ProjectName, ExpectedProject>>;
}

interface RetainedExpectations {
  readonly schemaVersion: string;
  readonly fixture: (ruleId: RuleId, kind: FixtureKind) => ExpectedProject;
}

type JsonObject = Record<string, unknown>;

const object = (value: unknown, label: string): JsonObject => {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label} must be an object`);
  const result: JsonObject = {};
  for (const [key, entry] of Object.entries(value)) result[key] = entry;
  return result;
};
const array = (value: unknown, label: string): readonly unknown[] => {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
};
const string = (value: unknown, label: string): string => {
  if (typeof value !== 'string') throw new Error(`${label} must be a string`);
  return value;
};
const number = (value: unknown, label: string): number => {
  if (typeof value !== 'number') throw new Error(`${label} must be a number`);
  return value;
};
const boolean = (value: unknown, label: string): boolean => {
  if (typeof value !== 'boolean') throw new Error(`${label} must be a boolean`);
  return value;
};
const isRuleId = (value: string): value is RuleId => ruleIds.some((ruleId) => ruleId === value);
const finding = (value: unknown, label: string): Finding => {
  const record = object(value, label);
  const ruleId = string(record.ruleId, `${label}.ruleId`);
  if (!isRuleId(ruleId)) throw new Error(`${label}.ruleId is unsupported`);
  const severity = string(record.severity, `${label}.severity`);
  if (severity !== 'error' && severity !== 'warning')
    throw new Error(`${label}.severity is unsupported`);
  return {
    ruleId,
    severity,
    message: string(record.message, `${label}.message`),
    path: string(record.path, `${label}.path`),
    line: number(record.line, `${label}.line`),
    column: number(record.column, `${label}.column`),
    fingerprint: string(record.fingerprint, `${label}.fingerprint`),
    baseline: boolean(record.baseline, `${label}.baseline`)
  };
};
const project = (value: unknown, label: string): ExpectedProject => {
  const record = object(value, label);
  return {
    verdict: string(record.verdict, `${label}.verdict`),
    toolFailures:
      record.toolFailures === undefined
        ? []
        : array(record.toolFailures, `${label}.toolFailures`).map((entry, index) =>
            string(entry, `${label}.toolFailures[${index}]`)
          ),
    findings: array(record.findings, `${label}.findings`).map((entry, index) =>
      finding(entry, `${label}.findings[${index}]`)
    )
  };
};
const decodeExpectations = (value: unknown): Expectations => {
  const record = object(value, 'expectations');
  const projects = object(record.projects, 'expectations.projects');
  return {
    schemaVersion: string(record.schemaVersion, 'expectations.schemaVersion'),
    projects: {
      qualification: project(projects.qualification, 'qualification'),
      fulfillment: project(projects.fulfillment, 'fulfillment'),
      registry: project(projects.registry, 'registry')
    }
  };
};
const decodeRetained = (value: unknown): RetainedExpectations => {
  const record = object(value, 'retained');
  const fixtures = object(record.fixtures, 'retained.fixtures');
  return {
    schemaVersion: string(record.schemaVersion, 'retained.schemaVersion'),
    fixture: (ruleId, kind) => {
      const byRule = object(fixtures[ruleId], `retained.${ruleId}`);
      return project(byRule[kind], `retained.${ruleId}.${kind}`);
    }
  };
};
const expectations = decodeExpectations(
  JSON.parse(readFileSync(resolve(fixtureRoot, 'expectations.json'), 'utf8'))
);
const retained = decodeRetained(
  JSON.parse(readFileSync(resolve(fixtureRoot, 'retained-identities.json'), 'utf8'))
);
const projectRoot = (name: ProjectName): string =>
  name === 'qualification' ? resolve(fixtureRoot, name) : resolve(fixtureRoot, 'heldout', name);
const scan = (root: string): Receipt => evaluate(loadPolicy(root), 'scan', clock).receipt;
const qualification = scan(projectRoot('qualification'));

for (const ruleId of ruleIds) {
  test(`${ruleId} matches its bounded positive, negative and adversarial contract`, () => {
    const expected = expectations.projects.qualification.findings.filter(
      (finding) => finding.ruleId === ruleId
    );
    const actual = qualification.findings.filter((finding) => finding.ruleId === ruleId);
    assert.ok(expected.length > 0, `${ruleId} requires a positive control`);
    assert.deepEqual(actual, expected);
    assert.deepEqual(qualification.decisionInputs.toolFailures, []);
    assert.equal(qualification.verdict.kind, 'Fail');
  });
}

for (const name of heldOutNames) {
  test(`${name} standalone held-out project matches every frozen observation`, () => {
    const actual = scan(projectRoot(name));
    const expected = expectations.projects[name];
    assert.equal(actual.verdict.kind, expected.verdict);
    assert.deepEqual(actual.findings, expected.findings);
    assert.deepEqual(actual.decisionInputs.toolFailures, expected.toolFailures);
    assert.equal(actual.identity?.complete, true);
    assert.equal(actual.identity?.locks.length, 1);
  });
}

test('all eleven retained fixture pairs preserve verdicts and observation identities', () => {
  for (const ruleId of ruleIds) {
    for (const kind of fixtureKinds) {
      const actual = scan(resolve('tests/fixtures/rules', ruleId, kind));
      const expected = retained.fixture(ruleId, kind);
      assert.equal(actual.verdict.kind, expected.verdict, `${ruleId} ${kind} verdict`);
      assert.deepEqual(actual.findings, expected.findings, `${ruleId} ${kind} findings`);
    }
  }
});

test('allow-with-receipt changes only B03 severity and retains all four payloads', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'ts-assay-wp4-policy-'));
  try {
    cpSync(projectRoot('qualification'), root, { recursive: true });
    const path = resolve(root, '.tsassay.json');
    const policy = object(JSON.parse(readFileSync(path, 'utf8')), 'policy');
    policy.escapeHatches = {
      assertions: 'allow-with-receipt',
      nonNullAssertions: 'allow-with-receipt',
      directives: 'allow-with-receipt'
    };
    writeFileSync(path, `${JSON.stringify(policy, null, 2)}\n`);
    const actual = scan(root);
    const expected = expectations.projects.qualification.findings.map(
      (finding): Finding =>
        finding.ruleId === 'TSA-B03' ? { ...finding, severity: 'warning' } : finding
    );
    assert.deepEqual(actual.findings, expected);
    assert.equal(actual.findings.filter((finding) => finding.ruleId === 'TSA-B03').length, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('fixed-clock JSON and SARIF are identical across unequal checkout roots', () => {
  const temporary = mkdtempSync(resolve(tmpdir(), 'ts-assay-wp4-roots-'));
  try {
    for (const name of projectNames) {
      const first = resolve(temporary, 'short', name);
      const second = resolve(temporary, 'a/much/longer/unequal/root', name);
      cpSync(projectRoot(name), first, { recursive: true });
      cpSync(projectRoot(name), second, { recursive: true });
      const left = evaluate(loadPolicy(first), 'scan', clock);
      const right = evaluate(loadPolicy(second), 'scan', clock);
      assert.equal(canonicalJson(left.receipt), canonicalJson(right.receipt), `${name} JSON`);
      assert.equal(canonicalJson(left.sarif), canonicalJson(right.sarif), `${name} SARIF`);
      assert.equal(canonicalJson(left.receipt).includes(temporary), false);
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});

test('expectation coverage is closed to eleven rules and fifty-one exact findings', () => {
  assert.equal(expectations.schemaVersion, 'ts-assay-wp4-expectations/0.1');
  assert.equal(retained.schemaVersion, 'ts-assay-wp4-retained/0.1');
  assert.deepEqual(
    ruleIds.map((ruleId) => retained.fixture(ruleId, 'bad').findings.length),
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
  );
  const projects = Object.values(expectations.projects);
  assert.equal(
    projects.reduce((count, project) => count + project.findings.length, 0),
    51
  );
  assert.deepEqual(
    [
      ...new Set(projects.flatMap((project) => project.findings.map((finding) => finding.ruleId)))
    ].sort(),
    [...ruleIds].sort()
  );
  for (const project of projects) {
    const identities = project.findings.map(
      (finding) =>
        `${finding.ruleId}\0${finding.path}\0${finding.line}\0${finding.column}\0${finding.message}`
    );
    assert.equal(new Set(identities).size, identities.length);
  }
  assert.equal(dirname(projectRoot('fulfillment')) === dirname(projectRoot('registry')), true);
});
