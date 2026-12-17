import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson, sha256 } from '../dist/src/canonical.js';
import { readReceipt } from '../dist/src/receipt.js';

const [output, firstRoot, secondRoot] = process.argv.slice(2);
assert.ok(output && firstRoot && secondRoot);
const bytes = (name) => readFileSync(join(output, name));
const receipt = (name) => readReceipt(bytes(name + '.json'));
const hash = (data) => createHash('sha256').update(data).digest('hex');
const expected = [
  ['first', 'Inconclusive'],
  ['second', 'Inconclusive'],
  ['verified', 'Pass'],
  ['violation', 'Fail'],
  ['broken', 'ToolFailure'],
  ['scope', 'Pass'],
  ['reference', 'Pass']
];

for (const [name, kind] of expected) {
  const current = receipt(name);
  assert.equal(current.schemaVersion, 'ts-assay-receipt/0.3');
  assert.equal(current.verdict.kind, kind);
  assert.equal(current.authoritative, kind === 'Pass');
  assert.equal(current.artifacts.sarifDigest, hash(bytes(name + '.sarif')));
  if (name !== 'broken') {
    assert.ok(current.identity);
    assert.equal(current.identity.schemaVersion, 'ts-assay-identity/0.1');
    assert.ok(current.identity.sources.length > 0);
    const sarif = JSON.parse(bytes(name + '.sarif').toString('utf8'));
    assert.equal(sarif.runs[0].properties.identityComplete, current.identity.complete);
    assert.deepEqual(
      sarif.runs[0].properties.sourceDispositions.map((source) => source.path),
      current.identity.sources.map((source) => source.path)
    );
  } else {
    assert.equal(current.identity, null);
  }
}

for (const name of ['first', 'second']) {
  for (const extension of ['json', 'sarif']) {
    const content = bytes(name + '.' + extension).toString('utf8');
    assert.equal(content.includes(firstRoot), false);
    assert.equal(content.includes(secondRoot), false);
  }
}
assert.deepEqual(bytes('first.json'), bytes('second.json'));
assert.deepEqual(bytes('first.sarif'), bytes('second.sarif'));
const withoutCommandOutput = (value) => {
  const requiredCommands = value.requiredCommands.map((command) => ({
    ...command,
    outputDigest: null
  }));
  const { digest, ...identityBase } = value.identity;
  const identity = {
    ...identityBase,
    digest: sha256(
      canonicalJson({
        identity: identityBase,
        candidate: value.candidate,
        toolchain: value.toolchain,
        policy: value.policy,
        projectConfig: value.projectConfig,
        packageLockDigest: value.packageLockDigest,
        scope: value.scope,
        requiredCommands
      })
    )
  };
  return { ...value, requiredCommands, identity };
};
assert.deepEqual(
  withoutCommandOutput(receipt('scope')),
  withoutCommandOutput(receipt('reference'))
);
assert.deepEqual(bytes('scope.sarif'), bytes('reference.sarif'));

const clean = receipt('verified');
assert.ok(clean.identity && clean.identity.sources.length > 0);
const source = clean.identity.sources[0];
const lock = clean.identity.locks[0];
const config = clean.projectConfig.chain[0];
assert.ok(source && lock && config);
const mutations = [
  {
    identity: {
      ...clean.identity,
      sources: clean.identity.sources.map((entry, index) =>
        index === 0 ? { ...entry, digest: '0'.repeat(64) } : entry
      )
    }
  },
  {
    identity: {
      ...clean.identity,
      policy: { ...clean.identity.policy, raw: clean.identity.policy.raw + ' ' }
    }
  },
  {
    identity: {
      ...clean.identity,
      policy: {
        ...clean.identity.policy,
        normalized: { ...clean.identity.policy.normalized, profile: 'converge' }
      }
    }
  },
  {
    projectConfig: {
      ...clean.projectConfig,
      chain: [{ ...config, digest: '1'.repeat(64) }, ...clean.projectConfig.chain.slice(1)]
    }
  },
  {
    identity: {
      ...clean.identity,
      locks: [{ ...lock, digest: '2'.repeat(64) }, ...clean.identity.locks.slice(1)]
    }
  },
  {
    identity: {
      ...clean.identity,
      project: {
        ...clean.identity.project,
        effectiveCompilerOptions: {
          ...clean.identity.project.effectiveCompilerOptions,
          configFilePath: firstRoot + '/tsconfig.json'
        }
      }
    }
  },
  { identity: { ...clean.identity, complete: false } }
];
for (const mutation of mutations) {
  assert.throws(() => readReceipt(canonicalJson({ ...clean, ...mutation })));
}
const violation = receipt('violation');
assert.ok(violation.findings.length > 0);
assert.throws(() =>
  readReceipt(
    canonicalJson({
      ...violation,
      findings: violation.findings.map((finding) => ({
        ...finding,
        fingerprint: '3'.repeat(64)
      }))
    })
  )
);

const scopePolicy = JSON.parse(readFileSync('eng/wp2.tsassay.json', 'utf8'));
const expectedScope = [...scopePolicy.domainGlobs, ...scopePolicy.boundaryGlobs].sort();
const scope = receipt('scope');
assert.deepEqual([...scope.scope.scannedPaths].sort(), expectedScope);
assert.equal(scope.identity?.complete, true);
assert.equal(scope.decisionInputs.inputsFresh, true);
assert.deepEqual(
  scope.requiredCommands.map((command) => command.command),
  ['npm run test:wp2', 'npm run typecheck']
);
assert.ok(scope.requiredCommands.every((command) => command.status === 'passed'));
assert.equal(scope.findings.length, 6);
for (const finding of scope.findings) {
  assert.equal(finding.ruleId, 'TSA-B03');
  assert.equal(finding.severity, 'warning');
}
console.log(
  JSON.stringify({
    kind: 'WP2EvidenceValidated',
    receipts: expected.length,
    identityMutationsRejected: mutations.length + 1,
    rootedReplay: true,
    scopedFiles: scope.scope.scannedPaths.length,
    scopedFindings: scope.findings.length
  })
);
