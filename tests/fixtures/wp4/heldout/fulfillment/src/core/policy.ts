export const unsafePayload = (payload: any): unknown => payload;
export const inferredPayload = (payload) => payload;
export const safePayload = (payload: unknown): unknown => payload;

const raw: unknown = '12';
export const assertedQuantity = raw as number;
// @ts-expect-error the held-out suppression has a real suppressed error
export const suppressedQuantity: number = 'twelve';
export const quantityText = 'payload as number';

export const rejectShipment = (): never => {
  throw new Error('shipment rejected');
};
export const rejection = (valid: boolean): 'accepted' | 'rejected' =>
  valid ? 'accepted' : 'rejected';

export const slot = (slots: Record<string, string>, name: string): string | undefined =>
  slots[name];
export const guardedSlot = (slots: Record<string, string>, name: string): string | undefined => {
  if (Object.hasOwn(slots, name)) return slots[name];
  return undefined;
};
export const fixedSlot = (slots: Record<string, string>): string | undefined => slots['priority'];
