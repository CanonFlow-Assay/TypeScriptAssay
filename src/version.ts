import { readFileSync } from 'node:fs';

// dist/src is shipped beneath the producer's own package root, even in an installed consumer.
const packageVersion = (): string => {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
  );
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('name' in manifest) ||
    manifest.name !== 'typescript-assay' ||
    !('version' in manifest) ||
    typeof manifest.version !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version)
  ) {
    throw new Error('Invalid TypeScriptAssay package metadata');
  }
  return manifest.version;
};

export const producerVersion = packageVersion();
