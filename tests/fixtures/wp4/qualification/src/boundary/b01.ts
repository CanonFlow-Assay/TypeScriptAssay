import type { Order } from '../domain/b01.js';

export const decodeOrder = (input: Order): Order => input;
export const decodeUnknown = (input: unknown): Order | null => null;
const privateDecode = (input: Order): Order => input;
export interface LocalInput {
  readonly total: number;
}
export const decodeLocal = (input: LocalInput): LocalInput => input;
export const retained = privateDecode;
