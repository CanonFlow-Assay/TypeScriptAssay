// Private entry point inside the transient scope. The parent must confirm
// ownership before this process is allowed to launch a policy command.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeSync } from 'node:fs';

const [executable, ...args] = process.argv.slice(2);
if (!executable) throw new Error('Missing executable');
writeSync(3, readFileSync('/proc/self/cgroup'));
process.stdin.once('data', (data: Buffer) => {
  process.stdin.pause();
  if (data.toString() !== 'start') throw new Error('Missing command ownership');
  const result = spawnSync(executable, args, {
    shell: false,
    stdio: ['ignore', 'inherit', 'inherit']
  });
  if (result.error) process.exitCode = 127;
  else if (result.signal !== null) process.exitCode = 126;
  else process.exitCode = result.status ?? 127;
});
