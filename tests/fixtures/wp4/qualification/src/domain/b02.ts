export const explicit = (value: any): unknown => value;
export const implicit = (value) => value;
export const unknownInput = (value: unknown): unknown => value;
export const generic = <T>(value: T): T => value;
export const note = 'any in text is not syntax';
