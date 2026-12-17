import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { extractArchive, inspectArchive } from './wp6-archive.mjs';

const octal = (value, length) => value.toString(8).padStart(length - 1, '0') + '\0';
const text = (target, offset, length, value) => target.write(value, offset, length, 'utf8');

function archive(entries, terminate = true) {
  const blocks = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.body ?? '');
    const header = Buffer.alloc(512);
    text(header, 0, 100, entry.name);
    text(header, 100, 8, octal(entry.mode ?? 0o644, 8));
    text(header, 108, 8, octal(0, 8));
    text(header, 116, 8, octal(0, 8));
    text(header, 124, 12, octal(entry.type === '5' ? 0 : body.length, 12));
    text(header, 136, 12, octal(0, 12));
    header.fill(0x20, 148, 156);
    text(header, 156, 1, entry.type ?? '0');
    text(header, 157, 100, entry.link ?? '');
    text(header, 257, 6, 'ustar\0');
    text(header, 263, 2, '00');
    text(
      header,
      148,
      8,
      octal(
        header.reduce((sum, byte) => sum + byte, 0),
        7
      ) + ' '
    );
    blocks.push(header);
    if (entry.type !== '5') {
      blocks.push(body);
      const padding = (512 - (body.length % 512)) % 512;
      if (padding) blocks.push(Buffer.alloc(padding));
    }
  }
  if (terminate) blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks), { mtime: 0 });
}

const valid = () =>
  archive([
    { name: 'package/', type: '5', mode: 0o755 },
    { name: 'package/package.json', body: '{"name":"fixture"}\n' },
    { name: 'package/dist/', type: '5', mode: 0o755 },
    { name: 'package/dist/cli.js', body: 'console.log("ok");\n', mode: 0o755 }
  ]);

test('canonical regular files and explicit directories extract safely', () => {
  const root = mkdtempSync(join(tmpdir(), 'wp6-archive-valid-'));
  const result = inspectArchive(valid());
  assert.deepEqual(
    result.files.map((entry) => entry.path),
    ['package/package.json', 'package/dist/cli.js']
  );
  assert.deepEqual(result.directories, ['package', 'package/dist']);
  const destination = join(root, 'installed');
  extractArchive(valid(), destination);
  assert.equal(readFileSync(join(destination, 'dist/cli.js'), 'utf8'), 'console.log("ok");\n');
});

for (const [name, bytes] of [
  ['parent traversal', archive([{ name: 'package/../escape', body: 'no' }])],
  ['absolute path', archive([{ name: '/tmp/escape', body: 'no' }])],
  ['backslash path', archive([{ name: 'package\\escape', body: 'no' }])],
  ['empty segment', archive([{ name: 'package//escape', body: 'no' }])],
  ['current segment', archive([{ name: 'package/./escape', body: 'no' }])],
  ['missing package root', archive([{ name: 'other/escape', body: 'no' }])],
  [
    'duplicate member',
    archive([
      { name: 'package/value', body: 'first' },
      { name: 'package/value', body: 'second' }
    ])
  ],
  [
    'normalized collision',
    archive([
      { name: 'package/a/b', body: 'first' },
      { name: 'package/a//b', body: 'second' }
    ])
  ],
  [
    'file parent collision',
    archive([
      { name: 'package/a', body: 'file' },
      { name: 'package/a/b', body: 'child' }
    ])
  ],
  [
    'file directory collision',
    archive([
      { name: 'package/a', body: 'file' },
      { name: 'package/a/', type: '5' }
    ])
  ],
  ['symbolic link', archive([{ name: 'package/link', type: '2', link: 'target' }])],
  ['hard link', archive([{ name: 'package/link', type: '1', link: 'package/target' }])],
  ['special entry', archive([{ name: 'package/fifo', type: '6' }])],
  ['truncated archive', valid().subarray(0, 30)],
  ['missing terminator', archive([{ name: 'package/value', body: 'value' }], false)]
])
  test(name + ' is rejected before extraction', () => {
    const root = mkdtempSync(join(tmpdir(), 'wp6-archive-reject-'));
    const sentinel = join(root, 'sentinel');
    writeFileSync(sentinel, 'unchanged');
    const destination = join(root, 'installed');
    assert.throws(() => inspectArchive(bytes), undefined, name);
    assert.throws(() => extractArchive(bytes, destination), undefined, name);
    assert.equal(existsSync(destination), false);
    assert.equal(readFileSync(sentinel, 'utf8'), 'unchanged');
  });

test('bad tar checksum is rejected after decompression', () => {
  const raw = gunzipSync(valid());
  raw[0] ^= 1;
  assert.throws(() => inspectArchive(gzipSync(raw, { mtime: 0 })), /checksum/);
});

test('an existing extraction destination is never replaced', () => {
  const root = mkdtempSync(join(tmpdir(), 'wp6-archive-existing-'));
  const destination = join(root, 'installed');
  mkdirSync(destination);
  writeFileSync(join(destination, 'sentinel'), 'keep');
  assert.throws(() => extractArchive(valid(), destination));
  assert.equal(readFileSync(join(destination, 'sentinel'), 'utf8'), 'keep');
});

test('a competing destination created between checking and mkdir survives', () => {
  const root = mkdtempSync(join(tmpdir(), 'wp6-archive-collision-'));
  const destination = join(root, 'reserved');
  const sentinel = join(destination, 'owned-by-other-writer');
  const fs = createRequire(import.meta.url)('node:fs');
  const original = fs.mkdirSync;
  let fired = false;
  fs.mkdirSync = function (path, ...args) {
    if (!fired && path === destination) {
      fired = true;
      original(destination);
      writeFileSync(sentinel, 'other writer', { flag: 'wx' });
    }
    return original(path, ...args);
  };
  syncBuiltinESMExports();
  try {
    assert.throws(() => extractArchive(valid(), destination), { code: 'EEXIST' });
  } finally {
    fs.mkdirSync = original;
    syncBuiltinESMExports();
  }
  assert.equal(fired, true);
  assert.equal(readFileSync(sentinel, 'utf8'), 'other writer');
});

test('a replacement directory is not removed after an acquired write failure', () => {
  const root = mkdtempSync(join(tmpdir(), 'wp6-archive-replacement-'));
  const destination = join(root, 'reserved');
  const sentinel = join(destination, 'replacement');
  const fs = createRequire(import.meta.url)('node:fs');
  const original = fs.writeFileSync;
  let fired = false;
  fs.writeFileSync = function (path, ...args) {
    if (!fired && typeof path === 'string' && path.startsWith(destination)) {
      fired = true;
      rmSync(destination, { recursive: true });
      mkdirSync(destination);
      original(sentinel, 'replacement', { flag: 'wx' });
      throw new Error('injected replacement failure');
    }
    return original(path, ...args);
  };
  syncBuiltinESMExports();
  try {
    assert.throws(() => extractArchive(valid(), destination), /injected replacement failure/);
  } finally {
    fs.writeFileSync = original;
    syncBuiltinESMExports();
  }
  assert.equal(fired, true);
  assert.equal(readFileSync(sentinel, 'utf8'), 'replacement');
});

test('an owned destination is removed after a real write failure', () => {
  const root = mkdtempSync(join(tmpdir(), 'wp6-archive-write-failure-'));
  const destination = join(root, 'reserved');
  const fs = createRequire(import.meta.url)('node:fs');
  const original = fs.writeFileSync;
  let fired = false;
  fs.writeFileSync = function (path, ...args) {
    if (!fired && typeof path === 'string' && path.startsWith(destination)) {
      fired = true;
      throw new Error('injected owned write failure');
    }
    return original(path, ...args);
  };
  syncBuiltinESMExports();
  try {
    assert.throws(() => extractArchive(valid(), destination), /injected owned write failure/);
  } finally {
    fs.writeFileSync = original;
    syncBuiltinESMExports();
  }
  assert.equal(fired, true);
  assert.equal(existsSync(destination), false);
});
