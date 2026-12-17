import { strict as assert } from 'node:assert';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  symlinkSync,
  linkSync,
  readlinkSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { canonicalJson, sha256 } from '../src/canonical.js';
import { evaluate } from '../src/evidence.js';
import { parseJson } from '../src/json.js';
import { readReceipt } from '../src/receipt.js';
import { legacyReceipt } from '../src/legacy.js';
import { loadPolicy } from '../src/policy.js';

const fixtureRoot = resolve('tests/fixtures/rules');
const clock = '2026-01-02T03:04:05.000Z';

const copiedFixture = (): string => {
  const path = mkdtempSync(resolve(tmpdir(), 'ts-assay-pnpm-'));
  cpSync(resolve(fixtureRoot, 'TSA-B01', 'good'), path, { recursive: true });
  cpSync(resolve('package-lock.json'), resolve(path, 'package-lock.json'));
  mkdirSync(resolve(path, 'artifacts'));
  return path;
};

const commands = (root: string, requiredCommands: readonly string[]): void => {
  const path = resolve(root, '.tsassay.json');
  const policy = parseJson(readFileSync(path), 'fixture policy');
  assert.ok(policy !== null && typeof policy === 'object' && !Array.isArray(policy));
  writeFileSync(path, JSON.stringify({ ...policy, requiredCommands }));
};

const runCli = (target: string, json: string, sarif: string) =>
  spawnSync(
    process.execPath,
    [resolve('dist/src/cli.js'), 'verify', target, '--json', json, '--sarif', sarif],
    { encoding: 'utf8', timeout: 30000 }
  );

test('verify binds pnpm lock bytes across independent roots', () => {
  const first = copiedFixture();
  const second = copiedFixture();
  try {
    for (const path of [first, second]) {
      unlinkSync(resolve(path, 'package-lock.json'));
      writeFileSync(resolve(path, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    }
    const firstReceipt = evaluate(loadPolicy(first), 'verify', clock).receipt;
    const secondReceipt = evaluate(loadPolicy(second), 'verify', clock).receipt;
    assert.equal(firstReceipt.verdict.kind, 'Pass');
    assert.equal(firstReceipt.authoritative, true);
    assert.equal(firstReceipt.packageLockDigest, sha256("lockfileVersion: '9.0'\n"));
    assert.equal(firstReceipt.identity?.primaryLock, 'pnpm-lock.yaml');
    assert.deepEqual(firstReceipt.identity?.locks, [
      {
        kind: 'pnpm-lock',
        path: 'pnpm-lock.yaml',
        digest: firstReceipt.packageLockDigest
      }
    ]);
    assert.deepEqual(readReceipt(canonicalJson(firstReceipt)), firstReceipt);
    assert.throws(() => legacyReceipt(firstReceipt, sha256('legacy sarif')), /pnpm/);
    assert.deepEqual(secondReceipt.identity?.locks, firstReceipt.identity?.locks);
    assert.equal(
      secondReceipt.projectConfig.effectiveCompilerOptionsDigest,
      firstReceipt.projectConfig.effectiveCompilerOptionsDigest
    );
    assert.equal(secondReceipt.packageLockDigest, firstReceipt.packageLockDigest);
    assert.equal(
      secondReceipt.candidate.sourceContentDigest,
      firstReceipt.candidate.sourceContentDigest
    );
  } finally {
    rmSync(first, { recursive: true, force: true });
    rmSync(second, { recursive: true, force: true });
  }
});

test('competing npm and pnpm locks cannot invent dependency identity', () => {
  const path = copiedFixture();
  try {
    writeFileSync(resolve(path, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    const result = evaluate(loadPolicy(path), 'verify', clock).receipt;
    assert.equal(result.verdict.kind, 'Inconclusive');
    assert.equal(result.authoritative, false);
    assert.equal(result.packageLockDigest, null);
    assert.equal(result.identity?.primaryLock, null);
    assert.deepEqual(
      result.identity?.locks.map((lock) => lock.kind),
      ['package-lock', 'pnpm-lock']
    );
    assert.deepEqual(readReceipt(canonicalJson(result)), result);
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
});

test('the nearest directory wins across package managers and preserves ancestor paths', () => {
  const parent = copiedFixture();
  const root = resolve(parent, 'project');
  try {
    cpSync(resolve(fixtureRoot, 'TSA-B01', 'good'), root, { recursive: true });
    writeFileSync(resolve(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    const local = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(local.authoritative, true);
    assert.deepEqual(
      local.identity?.locks.map((lock) => lock.path),
      ['pnpm-lock.yaml']
    );
    unlinkSync(resolve(root, 'pnpm-lock.yaml'));
    unlinkSync(resolve(parent, 'package-lock.json'));
    writeFileSync(resolve(parent, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    const ancestor = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(ancestor.authoritative, true);
    assert.equal(ancestor.identity?.primaryLock, '../pnpm-lock.yaml');
    assert.deepEqual(readReceipt(canonicalJson(ancestor)), ancestor);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('shrinkwrap takes precedence for npm and competes with pnpm', () => {
  const root = copiedFixture();
  try {
    writeFileSync(resolve(root, 'npm-shrinkwrap.json'), '{"lockfileVersion":3}\n');
    const npm = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(npm.authoritative, true);
    assert.equal(npm.identity?.primaryLock, 'npm-shrinkwrap.json');
    assert.equal(npm.packageLockDigest, sha256(readFileSync(resolve(root, 'package-lock.json'))));
    assert.deepEqual(readReceipt(canonicalJson(npm)), npm);
    unlinkSync(resolve(root, 'package-lock.json'));
    writeFileSync(resolve(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    const mixed = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(mixed.verdict.kind, 'Inconclusive');
    assert.equal(mixed.identity?.primaryLock, null);
    assert.equal(mixed.packageLockDigest, null);
    assert.deepEqual(readReceipt(canonicalJson(mixed)), mixed);
    commands(root, ['node -e "process.exit(1)"']);
    const failed = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(failed.verdict.kind, 'Fail');
    assert.deepEqual(readReceipt(canonicalJson(failed)), failed);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a pnpm lock does not qualify workspace expansion', () => {
  const root = copiedFixture();
  try {
    unlinkSync(resolve(root, 'package-lock.json'));
    writeFileSync(resolve(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    writeFileSync(resolve(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n");
    const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.equal(receipt.authoritative, false);
    assert.equal(receipt.identity?.project.workspace.kind, 'pnpm');
    assert.equal(receipt.identity?.project.workspace.supported, false);
    assert.deepEqual(readReceipt(canonicalJson(receipt)), receipt);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readback rejects inconsistent pnpm names, kinds and digest selection', () => {
  const root = copiedFixture();
  try {
    unlinkSync(resolve(root, 'package-lock.json'));
    writeFileSync(resolve(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    const receipt = evaluate(loadPolicy(root), 'scan', clock).receipt;
    const identity = receipt.identity;
    const lock = identity?.locks[0];
    assert.ok(identity && lock);
    assert.deepEqual(readReceipt(canonicalJson(receipt)), receipt);
    for (const altered of [
      { ...lock, kind: 'package-lock' },
      { ...lock, path: 'other/pnpm-lock.yaml' }
    ]) {
      assert.throws(
        () =>
          readReceipt(canonicalJson({ ...receipt, identity: { ...identity, locks: [altered] } })),
        /lock path/
      );
    }
    assert.throws(
      () => readReceipt(canonicalJson({ ...receipt, packageLockDigest: null })),
      /lock binding/
    );
    assert.throws(
      () =>
        readReceipt(canonicalJson({ ...receipt, identity: { ...identity, primaryLock: null } })),
      /lock binding/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a pnpm lock changed during a required command is Inconclusive', () => {
  const path = copiedFixture();
  try {
    unlinkSync(resolve(path, 'package-lock.json'));
    writeFileSync(resolve(path, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");

    commands(path, [
      "node -e \"require('node:fs').appendFileSync('pnpm-lock.yaml', 'changed\\n')\""
    ]);
    const result = evaluate(loadPolicy(path), 'verify', clock).receipt;
    assert.equal(result.verdict.kind, 'Inconclusive');
    assert.equal(result.authoritative, false);
    assert.ok(
      result.authorityLimitations.includes(
        'Observed source/policy/configuration/lock inputs changed during execution.'
      )
    );
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
});

test('CLI protects selected pnpm locks and absent competing lock destinations', () => {
  const root = copiedFixture();
  try {
    unlinkSync(resolve(root, 'package-lock.json'));
    const lock = resolve(root, 'pnpm-lock.yaml');
    const original = Buffer.from("lockfileVersion: '9.0'\n");
    writeFileSync(lock, original);
    assert.equal(runCli(root, lock, resolve(root, 'output.sarif')).status, 3);
    assert.deepEqual(readFileSync(lock), original);
    const competitor = resolve(root, 'package-lock.json');
    assert.equal(runCli(root, competitor, resolve(root, 'output.sarif')).status, 3);
    assert.equal(existsSync(competitor), false);
    const shrinkwrap = resolve(root, 'npm-shrinkwrap.json');
    assert.equal(
      runCli(root, resolve(shrinkwrap, 'report.json'), resolve(root, 'output.sarif')).status,
      3
    );
    assert.equal(existsSync(shrinkwrap), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI protects ancestor locks through direct, symbolic, and hard-link destinations', () => {
  const parent = mkdtempSync(resolve(tmpdir(), 'ts-assay-lock-parent-'));
  const root = resolve(parent, 'project');
  try {
    cpSync(resolve(fixtureRoot, 'TSA-B01', 'good'), root, { recursive: true });
    const lock = resolve(parent, 'pnpm-lock.yaml');
    const original = Buffer.from("lockfileVersion: '9.0'\n");
    writeFileSync(lock, original);
    const symlink = resolve(root, 'alias.json');
    symlinkSync(lock, symlink);
    assert.equal(runCli(root, symlink, resolve(root, 'output.sarif')).status, 3);
    assert.deepEqual(readFileSync(lock), original);
    const hardlink = resolve(root, 'hardlink.json');
    linkSync(lock, hardlink);
    assert.equal(runCli(root, hardlink, resolve(root, 'output.sarif')).status, 3);
    assert.deepEqual(readFileSync(lock), original);
    assert.equal(runCli(root, resolve(root, 'output.json'), lock).status, 3);
    assert.deepEqual(readFileSync(lock), original);
    unlinkSync(lock);
    const npmLock = resolve(parent, 'package-lock.json');
    writeFileSync(npmLock, readFileSync(resolve('package-lock.json')));
    const npmOriginal = readFileSync(npmLock);
    assert.equal(runCli(root, npmLock, resolve(root, 'output.sarif')).status, 3);
    assert.deepEqual(readFileSync(npmLock), npmOriginal);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('a newly selected nearer tsconfig invalidates verification', () => {
  const parent = mkdtempSync(resolve(tmpdir(), 'ts-assay-config-parent-'));
  const root = resolve(parent, 'project');
  try {
    cpSync(resolve(fixtureRoot, 'TSA-B01', 'good'), root, { recursive: true });
    writeFileSync(
      resolve(parent, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true }, include: ['project/src/**/*.ts'] })
    );
    unlinkSync(resolve(root, 'tsconfig.json'));

    commands(root, [
      "node -e \"require('node:fs').writeFileSync('tsconfig.json', JSON.stringify({compilerOptions:{strict:false},include:['src/**/*.ts']}))\""
    ]);
    const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.equal(receipt.authoritative, false);
    assert.ok(
      receipt.authorityLimitations.includes(
        'Observed source/policy/configuration/lock inputs changed during execution.'
      )
    );
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('a newly resolved extensionless extends target invalidates verification', () => {
  const root = copiedFixture();
  try {
    writeFileSync(
      resolve(root, 'tsconfig.json'),
      JSON.stringify({ extends: './base', include: ['src/**/*.ts'] })
    );
    writeFileSync(
      resolve(root, 'base.json'),
      JSON.stringify({ compilerOptions: { strict: true } })
    );

    commands(root, [
      "node -e \"require('node:fs').writeFileSync('base', JSON.stringify({compilerOptions:{strict:false}}))\""
    ]);
    const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.equal(receipt.authoritative, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('source identity hashes compiler-accepted UTF-16 bytes without lossy decoding', () => {
  const root = copiedFixture();
  try {
    writeFileSync(
      resolve(root, 'src/domain/user.ts'),
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(
          `${readFileSync(resolve(root, 'src/domain/user.ts'), 'utf8')}\nexport const label = 'café';\n`,
          'utf16le'
        )
      ])
    );

    writeFileSync(
      resolve(root, 'change.cjs'),
      "const fs = require('node:fs'); const path = 'src/domain/user.ts'; const original = fs.readFileSync(path, 'utf16le'); fs.writeFileSync(path, original.replace('café', 'cafè'), 'utf16le');\n"
    );
    commands(root, ['node change.cjs']);
    const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
    assert.equal(receipt.verdict.kind, 'Inconclusive');
    assert.equal(receipt.authoritative, false);
    assert.ok(
      receipt.authorityLimitations.includes(
        'Observed source/policy/configuration/lock inputs changed during execution.'
      )
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('competing locks retain existing ToolFailure verdicts', () => {
  for (const kind of ['broken-config', 'unavailable-command']) {
    const root = copiedFixture();
    try {
      writeFileSync(resolve(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
      if (kind === 'broken-config') writeFileSync(resolve(root, 'tsconfig.json'), '{bad');
      else {
        commands(root, ['not-a-real-ts-assay-command']);
      }
      const receipt = evaluate(loadPolicy(root), 'verify', clock).receipt;
      assert.equal(receipt.verdict.kind, 'ToolFailure', kind);
      assert.equal(receipt.authoritative, false, kind);
      assert.ok(
        receipt.authorityLimitations.some((item) => item.includes('Competing dependency locks'))
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test('CLI rejects dangling lock aliases before success and failure writes', () => {
  const root = copiedFixture();
  const parent = mkdtempSync(resolve(tmpdir(), 'ts-assay-dangling-parent-'));
  try {
    const lock = resolve(root, 'pnpm-lock.yaml');
    const alias = resolve(root, 'alias.json');
    symlinkSync(lock, alias);
    assert.equal(runCli(root, alias, resolve(root, 'output.sarif')).status, 3);
    assert.equal(existsSync(lock), false);
    assert.equal(runCli(root, resolve(root, 'output.json'), alias).status, 3);
    assert.equal(existsSync(lock), false);
    unlinkSync(alias);

    symlinkSync('created.json', lock);
    assert.equal(
      runCli(root, resolve(root, 'created.json'), resolve(root, 'output.sarif')).status,
      3
    );
    assert.equal(readlinkSync(lock), 'created.json');
    assert.equal(existsSync(resolve(root, 'created.json')), false);
    unlinkSync(lock);

    commands(root, ["node -e \"require('node:fs').symlinkSync('pnpm-lock.yaml','during.json')\""]);
    assert.equal(
      runCli(root, resolve(root, 'during.json'), resolve(root, 'output.sarif')).status,
      3
    );
    assert.equal(existsSync(lock), false);

    const nested = resolve(parent, 'project');
    cpSync(resolve(fixtureRoot, 'TSA-B01', 'good'), nested, { recursive: true });
    const ancestorAlias = resolve(nested, 'ancestor.json');
    symlinkSync(resolve(parent, 'pnpm-lock.yaml'), ancestorAlias);
    assert.equal(runCli(nested, ancestorAlias, resolve(nested, 'output.sarif')).status, 3);
    assert.equal(existsSync(resolve(parent, 'pnpm-lock.yaml')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test('CLI resolves linked parent directories before relative lock targets', () => {
  const linkedAlias = (root: string, target: string): string => {
    mkdirSync(resolve(root, 'artifacts'), { recursive: true });
    mkdirSync(resolve(root, 'build'));
    symlinkSync('../build', resolve(root, 'artifacts/current'));
    symlinkSync(target, resolve(root, 'build/report.json'));
    return resolve(root, 'artifacts/current/report.json');
  };

  const direct = copiedFixture();
  const during = copiedFixture();
  const failure = copiedFixture();
  const ordinary = copiedFixture();
  try {
    unlinkSync(resolve(direct, 'package-lock.json'));
    const lock = resolve(direct, 'pnpm-lock.yaml');
    const original = Buffer.from("lockfileVersion: '9.0'\n");
    writeFileSync(lock, original);
    const output = linkedAlias(direct, '../pnpm-lock.yaml');
    assert.equal(runCli(direct, output, resolve(direct, 'output.sarif')).status, 3);
    assert.deepEqual(readFileSync(lock), original);
    assert.equal(runCli(direct, resolve(direct, 'other.json'), output).status, 3);
    assert.deepEqual(readFileSync(lock), original);

    unlinkSync(resolve(during, 'package-lock.json'));
    mkdirSync(resolve(during, 'build'));
    symlinkSync('../build', resolve(during, 'artifacts/current'));
    writeFileSync(
      resolve(during, 'change.cjs'),
      "require('node:fs').symlinkSync('../pnpm-lock.yaml','build/report.json');\n"
    );

    commands(during, ['node change.cjs']);
    const duringOutput = resolve(during, 'artifacts/current/report.json');
    assert.equal(runCli(during, duringOutput, resolve(during, 'output.sarif')).status, 3);
    assert.equal(readlinkSync(resolve(during, 'build/report.json')), '../pnpm-lock.yaml');
    assert.equal(existsSync(resolve(during, 'pnpm-lock.yaml')), false);

    const failureOutput = linkedAlias(failure, '../pnpm-lock.yaml');
    writeFileSync(resolve(failure, '.tsassay.json'), '{"profile":"new"}\n');
    assert.equal(runCli(failure, failureOutput, resolve(failure, 'output.sarif')).status, 3);
    assert.equal(existsSync(resolve(failure, 'pnpm-lock.yaml')), false);

    mkdirSync(resolve(ordinary, 'artifacts'), { recursive: true });
    mkdirSync(resolve(ordinary, 'build'));
    symlinkSync('../build', resolve(ordinary, 'artifacts/current'));
    const ordinaryOutput = resolve(ordinary, 'artifacts/current/result.json');
    const result = runCli(ordinary, ordinaryOutput, resolve(ordinary, 'output.sarif'));
    const diagnostic = existsSync(ordinaryOutput)
      ? readFileSync(ordinaryOutput, 'utf8')
      : 'no receipt';
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${diagnostic}`);
    assert.equal(existsSync(resolve(ordinary, 'build/result.json')), true);
  } finally {
    for (const path of [direct, during, failure, ordinary])
      rmSync(path, { recursive: true, force: true });
  }
});

test('CLI follows symbolic links before processing subsequent parent components', () => {
  const targetRelative = copiedFixture();
  const reverseAbsent = copiedFixture();
  try {
    for (const root of [targetRelative, reverseAbsent]) {
      unlinkSync(resolve(root, 'package-lock.json'));
      mkdirSync(resolve(root, 'artifacts'), { recursive: true });
      mkdirSync(resolve(root, 'build'));
      symlinkSync('../build', resolve(root, 'artifacts/current'));
    }

    const lock = resolve(targetRelative, 'pnpm-lock.yaml');
    const original = Buffer.from("lockfileVersion: '9.0'\n");
    writeFileSync(lock, original);
    symlinkSync('current/../pnpm-lock.yaml', resolve(targetRelative, 'artifacts/output'));
    const output = resolve(targetRelative, 'artifacts/output');
    assert.equal(runCli(targetRelative, output, resolve(targetRelative, 'output.sarif')).status, 3);
    assert.deepEqual(readFileSync(lock), original);

    writeFileSync(resolve(reverseAbsent, 'pnpm-lock.yaml'), original);
    symlinkSync('artifacts/current/../result.json', resolve(reverseAbsent, 'package-lock.json'));
    assert.equal(
      runCli(
        reverseAbsent,
        resolve(reverseAbsent, 'result.json'),
        resolve(reverseAbsent, 'output.sarif')
      ).status,
      3
    );
    assert.equal(
      readlinkSync(resolve(reverseAbsent, 'package-lock.json')),
      'artifacts/current/../result.json'
    );
    assert.equal(existsSync(resolve(reverseAbsent, 'result.json')), false);
  } finally {
    rmSync(targetRelative, { recursive: true, force: true });
    rmSync(reverseAbsent, { recursive: true, force: true });
  }
});

test('CLI refuses parent creation that would change lock visibility', () => {
  const root = copiedFixture();
  try {
    rmSync(resolve(root, 'artifacts'), { recursive: true });
    unlinkSync(resolve(root, 'package-lock.json'));
    mkdirSync(resolve(root, 'locks'));
    const npmBytes = readFileSync(resolve('package-lock.json'));
    const pnpmBytes = Buffer.from("lockfileVersion: '9.0'\n");
    writeFileSync(resolve(root, 'locks/npm.json'), npmBytes);
    writeFileSync(resolve(root, 'pnpm-lock.yaml'), pnpmBytes);
    symlinkSync('artifacts/../locks/npm.json', resolve(root, 'package-lock.json'));
    const result = runCli(
      root,
      resolve(root, 'artifacts/ts-assay-receipt.json'),
      resolve(root, 'artifacts/ts-assay.sarif')
    );
    assert.equal(result.status, 3);
    assert.equal(existsSync(resolve(root, 'artifacts')), false);
    assert.equal(readlinkSync(resolve(root, 'package-lock.json')), 'artifacts/../locks/npm.json');
    assert.deepEqual(readFileSync(resolve(root, 'locks/npm.json')), npmBytes);
    assert.deepEqual(readFileSync(resolve(root, 'pnpm-lock.yaml')), pnpmBytes);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI permits a completed repeated link expansion and rejects a true cycle', () => {
  const root = copiedFixture();
  try {
    unlinkSync(resolve(root, 'package-lock.json'));
    mkdirSync(resolve(root, 'versions'));
    const npmBytes = readFileSync(resolve('package-lock.json'));
    writeFileSync(resolve(root, 'versions/npm.json'), npmBytes);
    symlinkSync('versions', resolve(root, 'current'));
    symlinkSync('current/lock.json', resolve(root, 'package-lock.json'));
    symlinkSync('../current/npm.json', resolve(root, 'versions/lock.json'));
    const result = runCli(
      root,
      resolve(root, 'artifacts/finite.json'),
      resolve(root, 'artifacts/finite.sarif')
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(readFileSync(resolve(root, 'package-lock.json')), npmBytes);
    unlinkSync(resolve(root, 'versions/lock.json'));
    symlinkSync('../package-lock.json', resolve(root, 'versions/lock.json'));
    const cycle = runCli(
      root,
      resolve(root, 'artifacts/cycle.json'),
      resolve(root, 'artifacts/cycle.sarif')
    );
    assert.equal(cycle.status, 3);
    assert.throws(() => readFileSync(resolve(root, 'package-lock.json')), /ELOOP/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
