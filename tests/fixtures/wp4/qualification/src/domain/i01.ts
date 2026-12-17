export type MutableNames = { readonly names: Array<string> };
export type MutableMap = { readonly values: Map<string, number> };
export type MutableSet = { readonly values: Set<string> };
export interface MutableContract {
  value: number;
  readonly nested: { mutable: string };
}
export type NestedMutable = { readonly values: ReadonlyArray<{ name: string }> };
export type Immutable = {
  readonly names: readonly string[];
  readonly nested: { readonly name: string };
};
type PrivateMutable = { value: number };
export const privateShape = (value: PrivateMutable): PrivateMutable => value;
