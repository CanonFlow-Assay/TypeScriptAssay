export interface OrderDto {
  readonly total: number;
}
interface orderDto {
  readonly total: number;
}
declare namespace Transport {
  interface OrderDto {
    readonly total: number;
  }
}

export const fromDto = (input: OrderDto): number => input.total;
export const fromQualifiedDto = (input: Transport.OrderDto): number => input.total;
export const lowercaseName = (input: orderDto): number => input.total;
export const valueWithDtoName = 1;
