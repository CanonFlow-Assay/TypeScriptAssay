export interface OrderDto {
  readonly total: number;
}

export const decode = (input: OrderDto): number => input.total;
