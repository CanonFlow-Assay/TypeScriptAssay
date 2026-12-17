export interface Order {
  readonly total: number;
}

export const identity = (order: Order): Order => order;
