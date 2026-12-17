export const adapterFailure = (): never => {
  throw new Error('adapter failure is outside the domain rule');
};
