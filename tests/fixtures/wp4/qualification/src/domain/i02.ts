export const append = (values: string[], value: string): number => values.push(value);
export const setName = (value: { name: string }, name: string): void => {
  value.name = name;
};
export const increment = (counter: { value: number }): void => {
  counter.value++;
};
export const localIncrement = (value: number): number => {
  let current = value;
  current++;
  return current;
};
export const immutable = (values: readonly string[]): string[] =>
  values.map((value) => value.toUpperCase());
interface CustomPush {
  readonly push: () => number;
}
export const invokeCustom = (value: CustomPush): number => value.push();
