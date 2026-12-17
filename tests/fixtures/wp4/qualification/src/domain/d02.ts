type Outcome =
  | { readonly kind: 'ok'; readonly value: string }
  | { readonly kind: 'error'; readonly reason: string };

export const missing = (outcome: Outcome): string => {
  switch (outcome.kind) {
    case 'ok':
      return outcome.value;
  }
  return 'closed';
};

export const complete = (outcome: Outcome): string => {
  switch (outcome.kind) {
    case 'ok':
      return outcome.value;
    case 'error':
      return outcome.reason;
  }
};

export const defaultOnly = (outcome: Outcome): string => {
  switch (outcome.kind) {
    default:
      return 'default is not a literal case';
  }
};

export const numeric = (value: number): number => {
  switch (value) {
    case 1:
      return 1;
    default:
      return 0;
  }
};

type Undiscriminated = { readonly value: string } | { readonly kind: 'known' };
export const undiscriminated = (value: Undiscriminated): string => {
  switch ('kind' in value ? value.kind : 'unknown') {
    case 'known':
      return 'known';
    default:
      return 'unknown';
  }
};
