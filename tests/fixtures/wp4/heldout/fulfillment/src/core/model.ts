export type Shipment =
  | { readonly kind: 'packed'; readonly parcel: string }
  | { readonly kind: 'delayed'; readonly reason: string };

export const shipmentLabel = (shipment: Shipment): string => {
  switch (shipment.kind) {
    case 'packed':
      return shipment.parcel;
  }
  return 'unavailable';
};

export const completeLabel = (shipment: Shipment): string => {
  switch (shipment.kind) {
    case 'packed':
      return shipment.parcel;
    case 'delayed':
      return shipment.reason;
  }
};
