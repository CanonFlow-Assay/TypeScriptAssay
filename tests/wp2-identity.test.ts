import { strict as assert } from 'node:assert';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { canonicalJson, sha256 } from '../src/canonical.js';
import { evaluate } from '../src/evidence.js';
import { loadPolicy } from '../src/policy.js';
import { readReceipt } from '../src/receipt.js';
import { legacyReceipt } from '../src/verdict.js';

const clock = '2026-12-13T00:00:00.000Z';
const fixture = resolve('tests/fixtures/rules/TSA-B02/bad');
const identityOf = (receipt: ReturnType<typeof evaluate>['receipt']) => {
  assert.ok(receipt.identity);
  return receipt.identity;
};

const copiedProject = (name: string): string => {
  const parent = mkdtempSync(join(tmpdir(), name));
  const root = join(parent, 'unequal', 'checkout', 'project');
  cpSync(fixture, root, { recursive: true });
  cpSync('package-lock.json', join(root, 'package-lock.json'));
  return root;
};

const editPolicy = (root: string, change: Record<string, unknown>): void => {
  const path = join(root, '.tsassay.json');
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value));
  writeFileSync(path, JSON.stringify({ ...value, ...change }, null, 2) + '\n');
};

test('v0.3 receipts and observation identities are deterministic across unequal roots', () => {
  const firstRoot = copiedProject('wp2-first-root-');
  const secondRoot = copiedProject('wp2-a-much-longer-second-root-');
  try {
    writeFileSync(
      join(firstRoot, 'src/domain/value.ts'),
      'export const first: any = 1; export const second: any = 2;\n'
    );
    writeFileSync(
      join(secondRoot, 'src/domain/value.ts'),
      'export const first: any = 1; export const second: any = 2;\n'
    );
    const first = evaluate(loadPolicy(firstRoot), 'verify', clock);
    const second = evaluate(loadPolicy(secondRoot), 'verify', clock);
    assert.equal(first.receipt.schemaVersion, 'ts-assay-receipt/0.3');
    assert.equal(first.receipt.findings.length, 2);
    assert.equal(new Set(first.receipt.findings.map((finding) => finding.fingerprint)).size, 2);
    assert.equal(canonicalJson(first.receipt), canonicalJson(second.receipt));
    assert.equal(canonicalJson(first.sarif), canonicalJson(second.sarif));
    assert.deepEqual(readReceipt(canonicalJson(first.receipt)), first.receipt);
    assert.throws(() =>
      readReceipt(
        JSON.stringify({
          ...first.receipt,
          findings: first.receipt.findings.map((finding) => ({
            ...finding,
            fingerprint: '3'.repeat(64)
          }))
        })
      )
    );
    assert.equal(first.receipt.projectConfig.effectiveCompilerOptionsDigest !== null, true);
    assert.equal(
      Object.hasOwn(
        identityOf(first.receipt).project.effectiveCompilerOptions ?? {},
        'configFilePath'
      ),
      false
    );
  } finally {
    rmSync(firstRoot, { recursive: true, force: true });
    rmSync(secondRoot, { recursive: true, force: true });
  }
});

test('source evidence binds every selected, excluded, generated and unloaded file', () => {
  const root = copiedProject('wp2-source-dispositions-');
  try {
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    writeFileSync(join(root, 'src/domain/unloaded.ts'), 'export const unloaded = 1;\n');
    writeFileSync(join(root, 'src/domain/excluded.ts'), 'export const excluded = 1;\n');
    writeFileSync(join(root, 'src/domain/generated.ts'), 'export const generated = 1;\n');
    editPolicy(root, {
      domainGlobs: ['src/domain/*.ts'],
      excludedGlobs: ['src/domain/excluded.ts'],
      generatedGlobs: ['src/domain/generated.ts']
    });
    writeFileSync(
      join(root, 'tsconfig.json'),
      JSON.stringify({ include: ['src/domain/value.ts'] }, null, 2) + '\n'
    );
    const evaluation = evaluate(loadPolicy(root), 'scan', clock);
    const receipt = evaluation.receipt;
    const dispositions = Object.fromEntries(
      identityOf(receipt).sources.map((source) => [source.path, source.disposition])
    );
    assert.deepEqual(dispositions, {
      'src/domain/excluded.ts': 'excluded',
      'src/domain/generated.ts': 'generated',
      'src/domain/unloaded.ts': 'unloaded',
      'src/domain/value.ts': 'analyzed'
    });
    for (const source of identityOf(receipt).sources) {
      assert.equal(source.digest, sha256(readFileSync(join(root, source.path))));
      assert.equal(source.byteLength, readFileSync(join(root, source.path)).byteLength);
    }
    assert.equal(identityOf(receipt).complete, false);
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.match(canonicalJson(evaluation.sarif), /"disposition": "unloaded"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('symlink and unsupported source matches are explicit and never silently analyzed', () => {
  const root = copiedProject('wp2-source-links-');
  try {
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    writeFileSync(join(root, 'src/domain/legacy.mts'), 'export const legacy = 1;\n');
    symlinkSync(join(root, 'src/domain/value.ts'), join(root, 'src/domain/link.ts'));
    editPolicy(root, { domainGlobs: ['src/domain/**/*'] });
    const receipt = evaluate(loadPolicy(root), 'scan', clock).receipt;
    const dispositions = Object.fromEntries(
      identityOf(receipt).sources.map((source) => [source.path, source.disposition])
    );
    assert.equal(dispositions['src/domain/link.ts'], 'symlink');
    assert.equal(dispositions['src/domain/legacy.mts'], 'unsupported');
    assert.equal(
      identityOf(receipt).sources.find((source) => source.path.endsWith('link.ts'))?.digest,
      null
    );
    assert.equal(identityOf(receipt).complete, false);
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.equal(receipt.findings.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readback rejects wrong source, policy, configuration, lock and observation identities', () => {
  const root = copiedProject('wp2-identity-mutations-');
  try {
    writeFileSync(join(root, 'src/domain/value.ts'), 'export const value = 1;\n');
    const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(receipt.verdict.kind, 'Pass');
    const source = identityOf(receipt).sources.find((entry) => entry.disposition === 'analyzed');
    const lock = identityOf(receipt).locks.find((entry) => entry.kind === 'package-lock');
    const config = receipt.projectConfig.chain[0];
    assert.ok(source && lock && config);
    const mutations = [
      {
        identity: {
          ...identityOf(receipt),
          sources: identityOf(receipt).sources.map((entry) =>
            entry.path === source.path ? { ...entry, digest: '0'.repeat(64) } : entry
          )
        }
      },
      {
        identity: {
          ...identityOf(receipt),
          policy: { ...identityOf(receipt).policy, raw: identityOf(receipt).policy.raw + ' ' }
        }
      },
      {
        identity: {
          ...identityOf(receipt),
          policy: {
            ...identityOf(receipt).policy,
            normalized: { ...identityOf(receipt).policy.normalized, profile: 'converge' }
          }
        }
      },
      {
        projectConfig: {
          ...receipt.projectConfig,
          chain: [{ ...config, digest: '1'.repeat(64) }, ...receipt.projectConfig.chain.slice(1)]
        }
      },
      {
        identity: {
          ...identityOf(receipt),
          locks: identityOf(receipt).locks.map((entry) =>
            entry.path === lock.path ? { ...entry, digest: '2'.repeat(64) } : entry
          )
        }
      },
      { identity: { ...identityOf(receipt), complete: false } }
    ];
    for (const mutation of mutations) {
      assert.throws(() => readReceipt(JSON.stringify({ ...receipt, ...mutation })));
    }
    assert.equal(Object.hasOwn(legacyReceipt(receipt, '0'.repeat(64)), 'identity'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('raw policy bytes and normalized meaning have separate stable identities', () => {
  const root = copiedProject('wp2-policy-identity-');
  try {
    const path = join(root, '.tsassay.json');
    const original = readFileSync(path);
    const before = evaluate(loadPolicy(root), 'scan', clock).receipt;
    writeFileSync(path, JSON.stringify(JSON.parse(original.toString('utf8'))) + '\n');
    const after = evaluate(loadPolicy(root), 'scan', clock).receipt;
    assert.notEqual(identityOf(before).policy.rawDigest, identityOf(after).policy.rawDigest);
    assert.equal(
      identityOf(before).policy.normalizedDigest,
      identityOf(after).policy.normalizedDigest
    );
    assert.equal(before.policy.digest, identityOf(before).policy.normalizedDigest);
    assert.equal(identityOf(before).policy.rawDigest, sha256(original));
    assert.equal(identityOf(after).policy.rawDigest, sha256(readFileSync(path)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
