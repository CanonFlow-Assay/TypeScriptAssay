import { readFileSync } from 'node:fs';

export const load = (path: string): string => readFileSync(path);
export const remote = (): Promise<Response> => fetch('/orders');
export const log = (value: string): void => console.log(value);
export const environment = (): string | undefined => process.env.HOME;
export const workingDirectory = (): string => process.cwd();
export const interval = (callback: () => void): number => setInterval(callback, 1);
export const timeout = (callback: () => void): number => setTimeout(callback, 1);
export const random = (): number => Math.random();
export const now = (): number => Date.now();
export const deterministic = (left: number, right: number): number => Math.max(left, right);
export const formatDate = (value: Date): string => value.toISOString();
export const localFetch = (fetch: () => number): number => fetch();
export const moduleName = 'node:fs in text';
