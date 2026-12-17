import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

export const json = (value) => JSON.stringify(value, null, 2) + '\n';
export const write = (path, value) => writeFileSync(path, json(value));
export const mib = 1024 * 1024;
export const clock = '2026-12-14T00:00:00.000Z';

export function inventory(root, limits) {
  const stack = [root];
  const result = { files: 0, bytes: 0, sources: 0, sourceBytes: 0 };
  while (stack.length) {
    const dir = stack.pop();
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const s = lstatSync(path);
      if (s.isDirectory()) {
        stack.push(path);
        continue;
      }
      if (!s.isFile()) throw Error('unsupported file entry');
      result.files++;
      result.bytes += s.size;
      if (result.files > limits.files) throw Error('file-count');
      if (result.bytes > limits.bytes) throw Error('input-bytes');
      if (path.endsWith('.ts')) {
        result.sources++;
        result.sourceBytes += s.size;
      }
    }
  }
  return result;
}

export const tests = {
  id: 'arithmetic',
  kind: 'test',
  format: 'tap',
  expectedTests: 2,
  executable: 'node',
  args: ['--test', '--test-reporter=tap', 'proof.mjs'],
  timeoutMs: 15000
};
export const compiler = {
  id: 'compile',
  kind: 'check',
  executable: 'tsc',
  args: ['-p', 'tsconfig.json', '--outDir', '../compiled'],
  timeoutMs: 30000
};
export function project(folder, count, commands = [compiler, tests]) {
  assert(Number.isSafeInteger(count) && count >= 2 && count <= 2048);
  const root = join(folder, 'project');
  const src = join(root, 'src');
  mkdirSync(join(src, 'domain'), { recursive: true });
  mkdirSync(join(src, 'boundary'));
  const pkg = { name: 'wp5-load', type: 'module', private: true, version: '1.0.0' };
  write(join(root, 'package.json'), pkg);
  write(join(root, 'package-lock.json'), {
    name: pkg.name,
    version: pkg.version,
    lockfileVersion: 3,
    requires: true,
    packages: { '': { name: pkg.name, version: pkg.version } }
  });
  write(join(root, 'tsconfig.json'), {
    compilerOptions: {
      strict: true,
      types: [],
      target: 'ES2022',
      module: 'NodeNext',
      rootDir: 'src',
      skipLibCheck: true
    },
    include: ['src/**/*.ts']
  });
  write(join(root, '.tsassay.json'), {
    schemaVersion: 'ts-assay-policy/0.2',
    profile: 'new',
    domainGlobs: ['src/domain/**/*.ts'],
    boundaryGlobs: ['src/boundary/**/*.ts'],
    excludedGlobs: [],
    discriminantFields: ['kind'],
    transportTypeNames: [],
    escapeHatches: {
      assertions: 'allow-with-receipt',
      nonNullAssertions: 'forbid',
      directives: 'forbid'
    },
    requiredCommands: commands
  });
  writeFileSync(
    join(src, 'boundary', 'edge.ts'),
    'export const decode = (value: unknown): boolean => typeof value === "number";\n'
  );
  for (let i = 0; i < count - 1; i++) {
    const lines = [];
    if (i % 64 === 0)
      lines.push('export const marker = (value: unknown): number => value as number;');
    for (let n = 0; n < 24; n++)
      lines.push(`export const add${n} = (value: number): number => value + ${i + n};`);
    writeFileSync(join(src, 'domain', 'unit' + i + '.ts'), lines.join('\n') + '\n');
  }
  write(join(folder, 'package.json'), { type: 'module', private: true });
  writeFileSync(
    join(root, 'proof.mjs'),
    `import test from 'node:test';
import assert from 'node:assert/strict';
import {add0} from '../compiled/domain/unit0.js';
import {add23} from '../compiled/domain/unit${count - 2}.js';
console.log('ts-assay',process.env.TS_ASSAY_RUN_ID,process.env.TS_ASSAY_SOURCE_DIGEST);
test('first module preserves zero',()=>assert.equal(add0(0),0));
test('last module adds the expected offset',()=>assert.equal(add23(1),${count + 22}));
`
  );
  return root;
}
