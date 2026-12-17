import type { Shipment } from '../core/model.js';

export const parseShipment = (input: Shipment): Shipment => input;
export const parseUnknown = (input: unknown): Shipment | null => null;
const internalShipment = (input: Shipment): Shipment => input;
export const retainedInternal = internalShipment;
