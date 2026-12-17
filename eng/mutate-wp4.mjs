import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const output = process.argv[2];
if (!output) throw new Error('Usage: node eng/mutate-wp4.mjs <fresh-external-directory>');
const out = resolve(output);
mkdirSync(out, { recursive: false });
const root = resolve('.');
const stage = mkdtempSync(resolve(tmpdir(), 'ts-assay-wp4-scanners-'));
const moduleRoot = realpathSync(resolve('node_modules'));
const typescriptManifest = JSON.parse(
  readFileSync(resolve(moduleRoot, 'typescript/package.json'), 'utf8')
);
assert.equal(typescriptManifest.version, '5.7.3');
const source = readFileSync('src/analyzer.ts', 'utf8');
const emitted = readFileSync('dist/src/analyzer.js', 'utf8');
const expectations = JSON.parse(readFileSync('tests/fixtures/wp4/expectations.json', 'utf8'));
const projectNames = ['qualification', 'fulfillment', 'registry'];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const mutations = [
  {
    id: 'TSA-B01-public-boundary',
    ruleId: 'TSA-B01',
    before: 'if (boundary && ts.isFunctionLike(node) && publicFunction(node)) {',
    after: 'if (false) {'
  },
  {
    id: 'TSA-B02-explicit-any',
    ruleId: 'TSA-B02',
    message: 'Explicit any is forbidden.',
    before: 'if (node.kind === ts.SyntaxKind.AnyKeyword)',
    after: 'if (false)'
  },
  {
    id: 'TSA-B02-implicit-any',
    ruleId: 'TSA-B02',
    message: 'Implicit any reported by the TypeScript compiler.',
    implicitAny: true,
    before: '[7005, 7006, 7008, 7019, 7034].includes(diagnostic.code)',
    after: 'false && [7005, 7006, 7008, 7019, 7034].includes(diagnostic.code)'
  },
  {
    id: 'TSA-B03-assertion',
    ruleId: 'TSA-B03',
    message: 'Type assertion requires explicit soundness-escape policy treatment.',
    before: 'if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {',
    after: 'if (false) {'
  },
  {
    id: 'TSA-B03-non-null',
    ruleId: 'TSA-B03',
    message: 'Non-null assertion requires explicit soundness-escape policy treatment.',
    before: 'if (ts.isNonNullExpression(node)) {',
    after: 'if (false) {'
  },
  {
    id: 'TSA-B03-directive',
    ruleId: 'TSA-B03',
    message: 'TypeScript suppression directive requires policy evidence.',
    before: "text.includes('@ts-ignore') || text.includes('@ts-expect-error')",
    after: "false && (text.includes('@ts-ignore') || text.includes('@ts-expect-error'))"
  },
  {
    id: 'TSA-D01-throw',
    ruleId: 'TSA-D01',
    before: 'if (domain && ts.isThrowStatement(node))',
    after: 'if (false)'
  },
  {
    id: 'TSA-D02-switch',
    ruleId: 'TSA-D02',
    before: 'if (domain && ts.isSwitchStatement(node)) {',
    after: 'if (false) {'
  },
  {
    id: 'TSA-D03-element-access',
    ruleId: 'TSA-D03',
    before: 'if (domain && ts.isElementAccessExpression(node)) {',
    after: 'if (false) {'
  },
  {
    id: 'TSA-I01-public-contract',
    ruleId: 'TSA-I01',
    before: '(ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&',
    after: 'false &&'
  },
  {
    id: 'TSA-I02-mutator',
    ruleId: 'TSA-I02',
    messagePrefix: 'Mutating operation ',
    before: 'if (mutators.has(node.expression.name.text))',
    after: 'if (false)'
  },
  {
    id: 'TSA-E01-infrastructure-import',
    ruleId: 'TSA-E01',
    messagePrefix: 'Effectful infrastructure module ',
    before: 'if (moduleName !== null && effectModule(moduleName))',
    after: 'if (false)'
  },
  {
    id: 'TSA-E01-direct-effect',
    ruleId: 'TSA-E01',
    messages: [
      'Direct effect fetch is forbidden in domain code.',
      'Direct effect setInterval is forbidden in domain code.',
      'Direct effect setTimeout is forbidden in domain code.'
    ],
    before: "['fetch', 'setInterval', 'setTimeout'].includes(node.expression.text)",
    after: "false && ['fetch', 'setInterval', 'setTimeout'].includes(node.expression.text)"
  },
  {
    id: 'TSA-E02-boundary-import',
    ruleId: 'TSA-E02',
    before: 'if (imported !== null && scope.boundaryAbsolutePaths.has(imported)) {',
    after: 'if (false) {'
  },
  {
    id: 'TSA-S01-transport-reference',
    ruleId: 'TSA-S01',
    before: 'policy.transportTypeNames.includes(typeReferenceName(node))',
    after: 'false && policy.transportTypeNames.includes(typeReferenceName(node))'
  }
];
const implicitDiagnostics = {
  qualification: ["src/domain/b02.ts: TS7006 Parameter 'value' implicitly has an 'any' type."],
  fulfillment: ["src/core/policy.ts: TS7006 Parameter 'payload' implicitly has an 'any' type."]
};

const replaceOnce = (text, before, after, label) => {
  const parts = text.split(before);
  assert.equal(parts.length, 2, `${label} mutation must have exactly one source site`);
  return parts[0] + after + parts[1];
};
const stageScanner = (name, changedEmitted, withModules = true) => {
  const directory = resolve(stage, name);
  mkdirSync(directory, { recursive: true });
  cpSync('dist', resolve(directory, 'dist'), { recursive: true });
  cpSync('package.json', resolve(directory, 'package.json'));
  if (withModules) symlinkSync(moduleRoot, resolve(directory, 'node_modules'), 'dir');
  if (changedEmitted !== undefined)
    writeFileSync(resolve(directory, 'dist/src/analyzer.js'), changedEmitted);
  return resolve(directory, 'dist');
};
const observe = (name, dist) => {
  const directory = resolve(out, name);
  mkdirSync(directory, { recursive: true });
  const result = spawnSync(process.execPath, ['eng/check-wp4-corpus.mjs', dist, '--observe'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, TS_ASSAY_CLOCK: '2026-12-13T00:00:00.000Z' }
  });
  writeFileSync(resolve(directory, 'stdout.log'), result.stdout);
  writeFileSync(resolve(directory, 'stderr.log'), result.stderr);
  let observation = null;
  let parseError = null;
  if (result.status === 0 && result.signal === null && result.stderr === '') {
    try {
      const decoded = JSON.parse(result.stdout);
      if (
        decoded.schemaVersion !== 'ts-assay-wp4-observations/0.1' ||
        !isDeepStrictEqual(Object.keys(decoded.projects).sort(), [...projectNames].sort())
      )
        throw new Error('Unexpected observation envelope');
      observation = decoded;
    } catch (error) {
      parseError = error instanceof Error ? error.message : String(error);
    }
  } else if (result.status !== 0 || result.signal !== null) parseError = 'scanner execution failed';
  else parseError = 'scanner wrote unexpected stderr';
  if (observation !== null)
    writeFileSync(
      resolve(directory, 'observation.json'),
      JSON.stringify(observation, null, 2) + '\n'
    );
  return {
    observation,
    execution: {
      exit: result.status,
      signal: result.signal,
      parseError,
      stdoutDigest: sha256(result.stdout),
      stderrDigest: sha256(result.stderr)
    }
  };
};
const selected = (finding, mutation) => {
  if (finding.ruleId !== mutation.ruleId) return false;
  if (mutation.messages !== undefined) return mutation.messages.includes(finding.message);
  if (mutation.message !== undefined) return finding.message === mutation.message;
  if (mutation.messagePrefix !== undefined)
    return finding.message.startsWith(mutation.messagePrefix);
  return true;
};
const expectedDelta = (mutation, baseline) => {
  const projects = {};
  const removed = {};
  let count = 0;
  for (const name of projectNames) {
    const original = baseline.projects[name];
    const losses = original.findings.filter((finding) => selected(finding, mutation));
    removed[name] = losses;
    count += losses.length;
    const lossIds = new Set(losses.map((finding) => JSON.stringify(finding)));
    const implicit = mutation.implicitAny === true && losses.length > 0;
    projects[name] = {
      verdict: implicit ? 'ToolFailure' : original.verdict,
      toolFailures: implicit ? implicitDiagnostics[name] : original.toolFailures,
      findings: original.findings.filter((finding) => !lossIds.has(JSON.stringify(finding)))
    };
  }
  assert.ok(count > 0, `${mutation.id} must select at least one clean finding`);
  return { projects, removed };
};
const classify = (mutation, observed, baseline) => {
  if (observed.observation === null) return { status: 'invalid', reason: 'invalid execution' };
  if (isDeepStrictEqual(observed.observation, baseline))
    return { status: 'survived', reason: 'clean and mutant observations are identical' };
  const expected = expectedDelta(mutation, baseline);
  if (isDeepStrictEqual(observed.observation.projects, expected.projects))
    return { status: 'killed', reason: 'exact intended semantic delta', ...expected };
  return { status: 'invalid', reason: 'unrelated or incomplete semantic delta', ...expected };
};
const assertEvidenceContainsNoModules = (directory) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    assert.equal(entry.isSymbolicLink(), false, 'evidence must not contain dependency links');
    assert.notEqual(entry.name, 'node_modules', 'evidence must not contain copied modules');
    if (entry.isDirectory()) assertEvidenceContainsNoModules(resolve(directory, entry.name));
  }
};

try {
  const baselineRun = observe('baseline', stageScanner('clean', emitted));
  assert.equal(baselineRun.execution.exit, 0, 'clean scanner must start outside the repository');
  assert.equal(baselineRun.execution.signal, null);
  assert.notEqual(
    baselineRun.observation,
    null,
    'clean scanner must produce structured observations'
  );
  assert.deepEqual(
    baselineRun.observation.projects,
    expectations.projects,
    'clean staged scanner must match the frozen corpus'
  );
  const baseline = baselineRun.observation;
  const results = [];
  for (const [index, mutation] of mutations.entries()) {
    const changedSource = replaceOnce(source, mutation.before, mutation.after, mutation.id);
    const changedEmitted = replaceOnce(emitted, mutation.before, mutation.after, mutation.id);
    const directory = resolve(out, mutation.id);
    mkdirSync(directory);
    writeFileSync(resolve(directory, 'source-before.ts'), source);
    writeFileSync(resolve(directory, 'source-after.ts'), changedSource);
    const observed = observe(mutation.id, stageScanner('mutant-' + index, changedEmitted));
    const classification = classify(mutation, observed, baseline);
    if (classification.projects !== undefined)
      writeFileSync(
        resolve(directory, 'expected-observation.json'),
        JSON.stringify(
          { schemaVersion: baseline.schemaVersion, projects: classification.projects },
          null,
          2
        ) + '\n'
      );
    results.push({
      id: mutation.id,
      ruleId: mutation.ruleId,
      source: 'src/analyzer.ts',
      line: source.slice(0, source.indexOf(mutation.before)).split('\n').length,
      emitted: 'dist/src/analyzer.js',
      before: mutation.before,
      after: mutation.after,
      status: classification.status,
      reason: classification.reason,
      execution: observed.execution,
      expectedRemoved: classification.removed ?? null,
      beforeDigest: sha256(source),
      afterDigest: sha256(changedSource),
      emittedBeforeDigest: sha256(emitted),
      emittedAfterDigest: sha256(changedEmitted)
    });
  }

  mkdirSync(resolve(out, 'controls'));
  const unchangedRun = observe('controls/unchanged', stageScanner('unchanged', emitted));
  const unchangedStatus =
    unchangedRun.observation !== null && isDeepStrictEqual(unchangedRun.observation, baseline)
      ? 'survived'
      : 'invalid';
  const missingModulesRun = observe(
    'controls/missing-modules',
    stageScanner('missing-modules', emitted, false)
  );
  const missingModulesStatus = missingModulesRun.observation === null ? 'invalid' : 'survived';
  assert.equal(unchangedStatus, 'survived', 'unchanged control must be identified as surviving');
  assert.equal(missingModulesStatus, 'invalid', 'missing-module failure must not be a kill');
  assert.match(missingModulesRun.execution.parseError ?? '', /scanner execution failed/);
  assert.match(
    readFileSync(resolve(out, 'controls/missing-modules/stderr.log'), 'utf8'),
    /ERR_MODULE_NOT_FOUND/
  );
  assert.match(
    readFileSync(resolve(out, 'controls/missing-modules/stderr.log'), 'utf8'),
    /typescript/
  );
  const controls = [
    { id: 'unchanged', expected: 'survived', observed: unchangedStatus },
    { id: 'missing-modules', expected: 'invalid', observed: missingModulesStatus }
  ];
  const summary = {
    schemaVersion: 'ts-assay-wp4-mutations/0.2',
    corpusDigest: sha256(readFileSync('tests/fixtures/wp4/expectations.json')),
    analyzerDigest: sha256(source),
    packageLockDigest: sha256(readFileSync('package-lock.json')),
    typescriptVersion: typescriptManifest.version,
    killed: results.filter((result) => result.status === 'killed').length,
    survived: results.filter((result) => result.status === 'survived').length,
    invalid: results.filter((result) => result.status === 'invalid').length,
    controls,
    mutations: results
  };
  writeFileSync(resolve(out, 'mutations.json'), JSON.stringify(summary, null, 2) + '\n');
  assert.equal(summary.survived, 0, 'every deliberate mutation must be detected');
  assert.equal(summary.invalid, 0, 'every mutation must execute with an exact semantic delta');
  assert.equal(summary.killed, mutations.length);
  assertEvidenceContainsNoModules(out);
  process.stdout.write(
    JSON.stringify({ killed: summary.killed, survived: 0, invalid: 0, controls }) + '\n'
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
