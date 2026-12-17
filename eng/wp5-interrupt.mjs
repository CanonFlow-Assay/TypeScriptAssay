// Qualification only. Deliver a real OS signal at a known synchronous compiler
// read. The host reads the real bytes and no return value is substituted.
import ts from 'typescript';
import { appendFileSync } from 'node:fs';
const { WP5_TRACE, WP5_PHASE } = process.env;
const original = ts.sys.readFile;
let count = 0;
ts.sys.readFile = function (name, ...args) {
  const data = original.call(this, name, ...args);
  if (name.endsWith('/src/domain/unit0.ts')) {
    count++;
    const send = count === Number(WP5_PHASE);
    appendFileSync(
      WP5_TRACE,
      JSON.stringify({ pid: process.pid, name, count, send, bytes: Buffer.byteLength(data) }) + '\n'
    );
    if (send) process.kill(process.pid, 'SIGTERM');
  }
  return data;
};
