import { storedAsset } from '../storage/repository.js';

export const appendAlias = (aliases: string[], alias: string): number => aliases.push(alias);
export const rename = (asset: { name: string }, name: string): void => {
  asset.name = name;
};
export const labels = (aliases: readonly string[]): string[] =>
  aliases.map((alias) => alias.trim());
export const localCounter = (start: number): number => {
  let value = start;
  value++;
  return value;
};

export const download = (): Promise<Response> => fetch('/asset');
export const randomKey = (): number => Math.random();
export const largest = (left: number, right: number): number => Math.max(left, right);
export const readStored = (): string => storedAsset();
