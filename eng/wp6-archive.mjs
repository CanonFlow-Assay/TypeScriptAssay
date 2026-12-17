import { createHash } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const maxArchiveBytes = 64 * 1024 * 1024;
const maxEntries = 4096;
const decoder = new TextDecoder('utf-8', { fatal: true });
const ensure = (condition, message) => {
  if (!condition) throw new Error(message);
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const zero = (block) => block.every((byte) => byte === 0);

function stringField(header, offset, length) {
  const bytes = header.subarray(offset, offset + length);
  const end = bytes.indexOf(0);
  return decoder.decode(bytes.subarray(0, end < 0 ? length : end));
}

function octal(header, offset, length) {
  const raw = stringField(header, offset, length).replaceAll(' ', '').replaceAll('\0', '');
  ensure(/^[0-7]+$/.test(raw), 'Invalid tar numeric field');
  const value = Number.parseInt(raw, 8);
  ensure(Number.isSafeInteger(value), 'Tar numeric field is too large');
  return value;
}

function pax(body) {
  const records = new Map();
  let offset = 0;
  while (offset < body.length) {
    const space = body.indexOf(0x20, offset);
    ensure(space > offset, 'Malformed PAX record length');
    const length = Number(stringField(body, offset, space - offset));
    ensure(Number.isSafeInteger(length) && length > 0, 'Invalid PAX record length');
    const end = offset + length;
    ensure(end <= body.length && body[end - 1] === 0x0a, 'Truncated PAX record');
    const record = decoder.decode(body.subarray(space + 1, end - 1));
    const equals = record.indexOf('=');
    ensure(equals > 0, 'Malformed PAX assignment');
    records.set(record.slice(0, equals), record.slice(equals + 1));
    offset = end;
  }
  return records;
}

function canonicalPath(raw, directory) {
  ensure(typeof raw === 'string' && raw.length > 0 && raw.length <= 4096, 'Invalid archive path');
  ensure(!raw.includes('\0') && !raw.includes('\\') && !raw.startsWith('/'), 'Noncanonical path');
  const path = directory && raw.endsWith('/') ? raw.slice(0, -1) : raw;
  const parts = path.split('/');
  ensure(
    parts.length >= 1 && parts.every((part) => part && part !== '.' && part !== '..'),
    'Noncanonical path'
  );
  ensure(parts[0] === 'package' && (parts.length > 1 || directory), 'Package root required');
  return parts.join('/');
}

function parse(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const raw = gunzipSync(bytes, { maxOutputLength: maxArchiveBytes });
  const files = [];
  const directories = [];
  const occupied = new Set();
  let offset = 0;
  let extended = null;
  let entries = 0;
  let totalBytes = 0;
  let terminated = false;
  while (offset < raw.length) {
    ensure(offset + 512 <= raw.length, 'Truncated tar header');
    const header = raw.subarray(offset, offset + 512);
    offset += 512;
    if (zero(header)) {
      ensure(
        offset + 512 <= raw.length && zero(raw.subarray(offset, offset + 512)),
        'Missing tar terminator'
      );
      offset += 512;
      ensure(zero(raw.subarray(offset)), 'Unexpected trailing tar bytes');
      terminated = true;
      break;
    }
    const expected = octal(header, 148, 8);
    const copy = Buffer.from(header);
    copy.fill(0x20, 148, 156);
    ensure(copy.reduce((sum, byte) => sum + byte, 0) === expected, 'Invalid tar checksum');
    const headerSize = octal(header, 124, 12);
    const type = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
    const mode = octal(header, 100, 8) & 0o777;
    const prefix = stringField(header, 345, 500);
    const headerPath = (prefix ? prefix + '/' : '') + stringField(header, 0, 100);
    ensure(offset + headerSize <= raw.length, 'Truncated tar body');
    if (type === 'x') {
      ensure(!extended, 'Consecutive PAX headers are unsupported');
      extended = pax(raw.subarray(offset, offset + headerSize));
    } else {
      ensure(type !== 'g', 'Global PAX headers are unsupported');
      ensure(!['L', 'K'].includes(type), 'GNU long-name entries are unsupported');
      const size = extended?.has('size') ? Number(extended.get('size')) : headerSize;
      ensure(
        Number.isSafeInteger(size) && size >= 0 && size === headerSize,
        'Unsupported PAX size'
      );
      const path = canonicalPath(extended?.get('path') ?? headerPath, type === '5');
      ensure(!occupied.has(path), 'Duplicate or colliding archive member: ' + path);
      occupied.add(path);
      if (type === '0') {
        const body = raw.subarray(offset, offset + size);
        files.push({ path, size, mode, sha256: sha256(body), body });
        totalBytes += size;
      } else {
        ensure(type === '5' && size === 0, 'Only regular files and directories are supported');
        directories.push(path);
      }
      extended = null;
      entries++;
      ensure(
        entries <= maxEntries && totalBytes <= maxArchiveBytes,
        'Archive qualification limit exceeded'
      );
    }
    const padding = (512 - (headerSize % 512)) % 512;
    ensure(offset + headerSize + padding <= raw.length, 'Truncated tar entry');
    offset += headerSize + padding;
  }
  ensure(terminated, 'Missing tar terminator');
  ensure(files.length > 0, 'Package contains no regular files');
  const filePaths = new Set(files.map((entry) => entry.path));
  for (const path of occupied) {
    const parts = path.split('/');
    for (let index = 1; index < parts.length; index++)
      ensure(!filePaths.has(parts.slice(0, index).join('/')), 'File/directory archive collision');
  }
  return {
    files,
    directories,
    normalizedDigest: sha256(
      JSON.stringify({
        files: files.map(({ body, ...entry }) => entry),
        directories
      })
    )
  };
}

export const inspectArchive = (input) => {
  const { files, directories, normalizedDigest } = parse(input);
  return {
    files: files.map(({ body, ...entry }) => entry),
    directories,
    normalizedDigest
  };
};

export const extractArchive = (input, destination) => {
  ensure(
    lstatSync(destination, { throwIfNoEntry: false }) === undefined,
    'Extraction destination exists'
  );
  const archive = parse(input);
  let owned = null;
  try {
    mkdirSync(destination);
    const fd = openSync(
      destination,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
    );
    const stat = fstatSync(fd, { bigint: true });
    owned = { fd, dev: stat.dev, ino: stat.ino };
    for (const directory of archive.directories)
      mkdirSync(join(destination, ...directory.split('/').slice(1)), { recursive: true });
    for (const file of archive.files) {
      const path = join(destination, ...file.path.split('/').slice(1));
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file.body, { flag: 'wx', mode: file.mode });
    }
  } catch (error) {
    if (owned) {
      const current = lstatSync(destination, { bigint: true, throwIfNoEntry: false });
      if (current?.dev === owned.dev && current.ino === owned.ino)
        rmSync(destination, { recursive: true, force: true });
    }
    throw error;
  } finally {
    if (owned) closeSync(owned.fd);
  }
};
