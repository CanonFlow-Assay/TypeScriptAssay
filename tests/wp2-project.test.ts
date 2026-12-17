import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { canonicalJson, sha256 } from '../src/canonical.js';
import { evaluate, toSarif } from '../src/evidence.js';
import { portablePath, normalizePortablePath } from '../src/identity.js';
import { loadPolicy } from '../src/policy.js';
import { readReceipt } from '../src/receipt.js';
import { legacyReceipt } from '../src/verdict.js';

const clock = '2026-12-13T00:00:00.000Z';
const fixture = resolve('tests/fixtures/rules/TSA-B02/bad');
const identityOf = (receipt: ReturnType<typeof evaluate>['receipt']) => {
  assert.ok(receipt.identity);
  return receipt.identity;
};

const project = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'wp2 project paths '));
  cpSync(fixture, root, { recursive: true });
  cpSync('package-lock.json', join(root, 'package-lock.json'));
  writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
  return root;
};

test('portable paths normalize nesting, separators and parent components without absolutes', () => {
  const root = resolve('/tmp/root/checkout');
  assert.equal(
    portablePath(root, join(root, 'src/domain/../domain/value.ts')),
    'src/domain/value.ts'
  );
  assert.equal(
    normalizePortablePath('src\\domain\\.\\nested\\..\\value.ts'),
    'src/domain/value.ts'
  );
  assert.equal(portablePath(root, resolve(root, '../shared/config.json')), '../shared/config.json');
  assert.equal(portablePath(root, root), '.');
  assert.equal(portablePath(root, '/'), '../../..');
  assert.equal(normalizePortablePath('../shared/./config.json'), '../shared/config.json');
  assert.throws(() => normalizePortablePath('/absolute/value.ts'));
});

test('relative, nested, absolute and dot-dot CLI targets do not leak checkout roots', () => {
  const root = project();
  const out = mkdtempSync(join(tmpdir(), 'wp2-path-reports-'));
  const cli = resolve('dist/src/cli.js');
  try {
    mkdirSync(join(root, 'tools'));
    const targets = [root, '.', '../src', './tools/..'];
    for (const [index, target] of targets.entries()) {
      const cwd = target === '../src' ? join(root, 'tools') : root;
      const actualTarget = target === '../src' ? '..' : target;
      const json = join(out, `receipt-${index}.json`);
      const sarif = join(out, `report-${index}.sarif`);
      const result = spawnSync(
        process.execPath,
        [cli, 'scan', actualTarget, '--json', json, '--sarif', sarif, '--clock', clock],
        { cwd, encoding: 'utf8', timeout: 30_000 }
      );
      assert.equal(result.status, 2, result.stdout + result.stderr);
      for (const path of [json, sarif]) {
        const content = readFileSync(path, 'utf8');
        assert.equal(content.includes(root), false, path + ' leaked ' + root);
        assert.equal(content.includes(root.replaceAll('/', '\\')), false);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('project references bind resolved config bytes and missing references fail closed', () => {
  const parent = mkdtempSync(join(tmpdir(), 'wp2-references-'));
  const root = join(parent, 'application');
  const shared = join(parent, 'shared');
  try {
    cpSync(fixture, root, { recursive: true });
    cpSync('package-lock.json', join(root, 'package-lock.json'));
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    mkdirSync(join(shared, 'src'), { recursive: true });
    writeFileSync(join(shared, 'src/value.ts'), 'export const shared = 1;\n');
    writeFileSync(
      join(shared, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { composite: true }, include: ['src/**/*.ts'] }, null, 2)
    );
    const config = join(root, 'tsconfig.json');
    writeFileSync(
      config,
      JSON.stringify(
        {
          compilerOptions: { strict: true, noEmit: true },
          include: ['src/**/*.ts'],
          references: [{ path: '../shared' }]
        },
        null,
        2
      )
    );
    const receipt = evaluate(loadPolicy(root), 'scan', clock).receipt;
    assert.equal(identityOf(receipt).project.references.length, 1);
    assert.equal(identityOf(receipt).project.references[0]?.status, 'resolved');
    assert.equal(
      identityOf(receipt).project.references[0]?.digest,
      sha256(readFileSync(join(shared, 'tsconfig.json')))
    );
    assert.match(
      identityOf(receipt).project.references[0]?.configPath ?? '',
      /shared\/tsconfig.json$/
    );
    writeFileSync(
      config,
      JSON.stringify({ include: ['src/**/*.ts'], references: [{ path: '../missing' }] }, null, 2)
    );
    const missing = evaluate(loadPolicy(root), 'scan', clock).receipt;
    assert.equal(missing.verdict.kind, 'ToolFailure');
    assert.equal(identityOf(missing).project.references[0]?.status, 'missing');
    assert.equal(identityOf(missing).complete, false);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('workspace expansion is an explicit coverage gap, not a clean single-project pass', () => {
  const root = project();
  try {
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ private: true, workspaces: ['packages/*'] }, null, 2)
    );
    const evaluation = evaluate(loadPolicy(root), 'verify', clock);
    const receipt = evaluation.receipt;
    assert.equal(identityOf(receipt).project.workspace.kind, 'npm');
    assert.equal(identityOf(receipt).project.workspace.supported, false);
    assert.equal(identityOf(receipt).complete, false);
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.equal(receipt.authoritative, false);
    assert.match(canonicalJson(evaluation.sarif), /workspace/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('duplicate members in policy and project configuration are rejected', () => {
  const root = project();
  try {
    const policy = join(root, '.tsassay.json');
    const original = readFileSync(policy, 'utf8');
    writeFileSync(
      policy,
      original.replace('"profile": "new"', '"profile": "new", "profile": "converge"')
    );
    assert.throws(() => loadPolicy(root), /duplicate member/);
    writeFileSync(policy, original);
    const config = join(root, 'tsconfig.json');
    const configOriginal = readFileSync(config, 'utf8');
    writeFileSync(config, configOriginal.replace('"include":', '"include": [], "include":'));
    const receipt = evaluate(loadPolicy(root), 'scan', clock).receipt;
    assert.equal(receipt.verdict.kind, 'ToolFailure');
    assert.equal(identityOf(receipt).complete, false);
    writeFileSync(config, configOriginal);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('compiler diagnostics and failure receipts redact the active checkout root', () => {
  const root = project();
  try {
    writeFileSync(join(root, 'tsconfig.json'), '{ "extends": "./missing.json" }');
    const evaluation = evaluate(loadPolicy(root), 'scan', clock);
    assert.equal(evaluation.receipt.verdict.kind, 'ToolFailure');
    for (const content of [canonicalJson(evaluation.receipt), canonicalJson(evaluation.sarif)]) {
      assert.equal(content.includes(root), false);
      assert.equal(content.includes(dirname(root) + '/'), false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('current v0.2 projections remain readable without inventing identity evidence', () => {
  const root = project();
  try {
    const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
    const old = legacyReceipt(
      receipt,
      sha256(canonicalJson(toSarif('', receipt.findings, receipt.toolchain.cli)))
    );
    const version2 = {
      ...old,
      schemaVersion: 'ts-assay-receipt/0.2',
      decisionInputs: receipt.decisionInputs
    };
    const decoded = readReceipt(canonicalJson(version2));
    assert.equal(decoded.schemaVersion, 'ts-assay-receipt/0.2');
    assert.equal(Object.hasOwn(decoded, 'identity'), false);
    assert.deepEqual(decoded, version2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a project reference changed by a required command makes verification stale', () => {
  const parent = mkdtempSync(join(tmpdir(), 'wp2-reference-freshness-'));
  const root = join(parent, 'application');
  const shared = join(parent, 'shared');
  try {
    cpSync(fixture, root, { recursive: true });
    cpSync('package-lock.json', join(root, 'package-lock.json'));
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    mkdirSync(join(shared, 'src'), { recursive: true });
    writeFileSync(join(shared, 'src/value.ts'), 'export const shared = 1;\n');
    const referenceConfig = join(shared, 'tsconfig.json');
    writeFileSync(
      referenceConfig,
      JSON.stringify({ compilerOptions: { composite: true }, include: ['src/**/*.ts'] }, null, 2)
    );
    writeFileSync(
      join(root, 'tsconfig.json'),
      JSON.stringify(
        {
          compilerOptions: { strict: true, noEmit: true },
          include: ['src/**/*.ts'],
          references: [{ path: '../shared' }]
        },
        null,
        2
      )
    );
    const policyPath = join(root, '.tsassay.json');
    const policy: unknown = JSON.parse(readFileSync(policyPath, 'utf8'));
    assert.ok(policy !== null && typeof policy === 'object' && !Array.isArray(policy));
    const requiredCommands = [
      "node -e \"require('node:fs').appendFileSync('../shared/tsconfig.json', ' ')\""
    ];
    writeFileSync(policyPath, JSON.stringify({ ...policy, requiredCommands }));
    const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.equal(receipt.decisionInputs.inputsFresh, false);
    assert.equal(receipt.authoritative, false);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
