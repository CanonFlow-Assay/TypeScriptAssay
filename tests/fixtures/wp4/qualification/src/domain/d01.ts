export const failure = (): never => {
  throw new Error('expected domain failure');
};

export const explicit = (valid: boolean): 'ok' | 'invalid' => (valid ? 'ok' : 'invalid');
