// Compatibility bridge for synchronous callers of evaluate(). The CLI awaits
// capture directly so SIGINT and SIGTERM can interrupt the active command.
import { readFileSync } from 'node:fs';
import { decodeSpec } from './commands.js';
import { capture } from './process-owner.js';
const sourceDigest = process.argv[2];
if (!sourceDigest) throw new Error('Missing source digest');
const input: unknown = JSON.parse(readFileSync(0, 'utf8'));
const declaration = typeof input === 'string' ? input : decodeSpec(input);
const result = await capture(
  declaration,
  process.cwd(),
  sourceDigest,
  new AbortController().signal
);
process.stdout.write(JSON.stringify(result));
