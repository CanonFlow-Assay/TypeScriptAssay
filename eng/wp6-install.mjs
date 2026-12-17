import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync
} from 'node:fs';
import { join, relative } from 'node:path';
import { inspectArchive } from './wp6-archive.mjs';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const fileSha256 = (path) => sha256(readFileSync(path));
export const fileIntegrity = (path) =>
  'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64');

export function inventory(root) {
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      assert.equal(entry.isSymbolicLink(), false, 'Linked inventory input is unsupported');
      if (entry.isDirectory()) visit(path);
      else {
        assert.equal(entry.isFile(), true, 'Inventory input is not a regular file');
        files.push({ path: relative(root, path), sha256: fileSha256(path) });
      }
    }
  };
  visit(root);
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

export const inventoryDigest = (root) => sha256(JSON.stringify(inventory(root)));

export function guardInstallation({ archive, expectedArchiveSha256, lock, expectedLockSha256 }) {
  assert.equal(fileSha256(archive), expectedArchiveSha256, 'Package archive identity changed');
  if (expectedLockSha256 === null) assert.equal(existsSync(lock), false, 'Unexpected initial lock');
  else assert.equal(fileSha256(lock), expectedLockSha256, 'Consumer lock identity changed');
  return inspectArchive(readFileSync(archive));
}

export function verifyInstalled(consumer, archive, expectedVersion) {
  const expected = inspectArchive(readFileSync(archive));
  const installed = join(consumer, 'node_modules/typescript-assay');
  assert.equal(lstatSync(installed).isDirectory(), true);
  assert.equal(realpathSync(installed), installed, 'Installed package must not be a link');
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'typescript-assay');
  assert.equal(manifest.version, expectedVersion);
  assert.deepEqual(manifest.bin, { 'ts-assay': './dist/src/cli.js' });
  const executable = join(installed, 'dist/src/cli.js');
  const bin = join(consumer, 'node_modules/.bin/ts-assay');
  assert.equal(lstatSync(bin).isSymbolicLink(), true, 'Installed bin mapping is missing');
  assert.equal(realpathSync(bin), executable, 'Installed bin resolves to the wrong target');
  accessSync(bin, constants.X_OK);
  assert.equal(statSync(executable).isFile(), true);
  const expectedFiles = expected.files
    .map((entry) => ({ ...entry, path: entry.path.slice('package/'.length) }))
    .sort((left, right) => left.path.localeCompare(right.path));
  const actualFiles = inventory(installed).map((entry) => {
    const expectedEntry = expectedFiles.find((candidate) => candidate.path === entry.path);
    assert.ok(expectedEntry, 'Unexpected installed package member: ' + entry.path);
    assert.equal(
      entry.sha256,
      expectedEntry.sha256,
      'Installed package bytes changed: ' + entry.path
    );
    return {
      ...expectedEntry,
      ...entry,
      mode: statSync(join(installed, entry.path)).mode & 0o777
    };
  });
  assert.deepEqual(
    actualFiles.map((entry) => entry.path),
    expectedFiles.map((entry) => entry.path),
    'Installed package scope differs from archive'
  );
  return {
    version: expectedVersion,
    archiveSha256: fileSha256(archive),
    archiveIntegrity: expected.normalizedDigest,
    installedIntegrity: sha256(JSON.stringify(actualFiles)),
    files: actualFiles.length,
    entries: actualFiles,
    executable: {
      path: 'node_modules/.bin/ts-assay',
      target: 'node_modules/typescript-assay/dist/src/cli.js',
      mode: statSync(executable).mode & 0o777
    },
    installed
  };
}
