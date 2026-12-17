import assert from 'node:assert/strict';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileIntegrity, sha256 } from './wp6-install.mjs';

// The second archive is the metadata-only forward/rollback fixture.
const digests = new Map([
  ['0.2.0', '268d5635fb1b735d636a5993c8740969383ce0248ca7b9306e4fbbd608d6ee6f'],
  ['0.2.1', '758ff47cf2d9addbb282eef2b0625418903106a086ee6895423d88359e3561fb']
]);
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function reviewedLock(version) {
  assert.ok(digests.has(version), 'Unreviewed consumer version');
  const bytes = readFileSync(
    new URL('./wp6-locks/' + version + '/package-lock.json', import.meta.url)
  );
  assert.equal(sha256(bytes), digests.get(version), 'Unreviewed consumer lock');
  return bytes;
}

export function stageConsumer(consumer, version) {
  const bytes = reviewedLock(version);
  const { packages } = JSON.parse(bytes);
  const vendor = 'vendor/typescript-assay-' + version + '.tgz';
  const entry = packages['node_modules/typescript-assay'];
  assert.equal(entry.version, version);
  assert.equal(entry.resolved, 'file:' + vendor);
  assert.equal(entry.integrity, fileIntegrity(join(consumer, vendor)));
  assert.deepEqual(packages[''].dependencies, { 'typescript-assay': entry.resolved });
  const manifest = join(consumer, 'package.json');
  const app = read(manifest);
  assert.equal(app.name, packages[''].name);
  assert.equal(app.version, packages[''].version);
  app.dependencies = packages[''].dependencies;
  writeFileSync(manifest, JSON.stringify(app, null, 2) + '\n');
  writeFileSync(join(consumer, 'package-lock.json'), bytes);
}

export function checkConsumer(consumer, version) {
  const bytes = reviewedLock(version);
  assert.deepEqual(readFileSync(join(consumer, 'package-lock.json')), bytes);
  const { packages } = JSON.parse(bytes);
  delete packages[''];
  const actual = read(join(consumer, 'node_modules/.package-lock.json'));
  assert.deepEqual(actual.packages, packages, 'Installed graph differs from reviewed lock');
  for (const [path, pin] of Object.entries(packages)) {
    const directory = join(consumer, path);
    assert.equal(realpathSync(directory), directory);
    const manifest = read(join(directory, 'package.json'));
    assert.equal(manifest.name, path.split('node_modules/').at(-1));
    assert.equal(manifest.version, pin.version, path);
  }
  return sha256(bytes);
}
