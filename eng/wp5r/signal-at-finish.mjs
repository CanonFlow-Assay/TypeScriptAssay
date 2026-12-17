import { appendFileSync } from 'node:fs';

const original = Array.prototype.sort;
let sent = false;
Array.prototype.sort = function (compare) {
  const stack = new Error().stack ?? '';
  const findings =
    this.length > 0 &&
    this.every(
      (value) =>
        typeof value === 'object' &&
        value !== null &&
        typeof value.ruleId === 'string' &&
        typeof value.fingerprint === 'string'
    );
  if (
    process.env.WP5_FINISH_ARMED !== '0' &&
    !sent &&
    findings &&
    /\n\s+at finish \(/.test(stack)
  ) {
    sent = true;
    appendFileSync(
      process.env.WP5_FINISH_TRACE,
      JSON.stringify({ pid: process.pid, count: this.length, stack }) + '\n'
    );
    process.kill(process.pid, 'SIGTERM');
  }
  return Reflect.apply(original, this, [compare]);
};
