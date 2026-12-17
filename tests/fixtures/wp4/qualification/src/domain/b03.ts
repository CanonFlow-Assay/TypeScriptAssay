const input: unknown = 1;
export const asserted = input as number;
export const angleAsserted = <number>input;
const container: { value?: number } = {};
export const present = container.value!;
// @ts-expect-error deliberate suppressed string assignment
export const suppressed: number = 'not a number';
export const text = 'value as number and @ts-ignore in text';
