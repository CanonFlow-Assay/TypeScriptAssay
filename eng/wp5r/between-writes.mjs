// Review #113. Interleave an actual competing create after the first write.
// This hook runs only in the fixture CLI, never in the product.
import * as fs from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';

const files = createRequire(import.meta.url)('node:fs');
const { openSync, writeFileSync } = files;
const { PAIR_MODE: mode, PAIR_SARIF: sarif, PAIR_JSON: json, PAIR_TRACE: trace } = process.env;
let first;
let second;
files.openSync = function (path, ...args) {
  const fd = openSync(path, ...args);
  if (path === sarif) first = fd;
  if (path === json) second = fd;
  return fd;
};

files.writeFileSync = function (target, ...args) {
  if (mode === 'short-write' && typeof second === 'number' && target === second) {
    writeFileSync(target, '{');
    fs.appendFileSync(trace, 'partial JSON\n');
    throw Error('injected second write failure');
  }
  writeFileSync(target, ...args);
  if (target !== sarif && target !== first) return;
  const bytes = fs.statSync(sarif).size;
  if (!bytes || fs.existsSync(json)) throw Error('unexpected publication order');
  writeFileSync(trace, 'SARIF written\n', { flag: 'wx' });
  if (mode === 'short-write') return;
  if (mode === 'replacement') {
    fs.unlinkSync(sarif);
    writeFileSync(sarif, 'replacement', { flag: 'wx' });
  }
  writeFileSync(json, 'collision', { flag: 'wx' });
};
syncBuiltinESMExports();
