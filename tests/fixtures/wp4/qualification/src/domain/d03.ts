type Values = Record<string, number>;

export const unguarded = (values: Values, key: string): number | undefined => values[key];
export const literal = (values: Values): number | undefined => values['total'];
export const inGuard = (values: Values, key: string): number | undefined => {
  if (key in values) return values[key];
  return 0;
};
export const hasOwnGuard = (values: Values, key: string): number | undefined => {
  if (Object.hasOwn(values, key)) return values[key];
  return 0;
};
export const wrongGuard = (values: Values, other: Values, key: string): number | undefined => {
  if (key in other) return values[key];
  return 0;
};
export const negatedGuard = (values: Values, key: string): number | undefined => {
  if (!(key in values)) return 0;
  return values[key];
};
