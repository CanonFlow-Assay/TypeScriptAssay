declare module 'node:fs' {
  export const readFileSync: (path: string) => string;
}

declare const process: {
  readonly cwd: () => string;
  readonly env: { readonly [key: string]: string | undefined };
};
