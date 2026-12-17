export interface AssetDto {
  readonly identifier: string;
}
export interface MutableAsset {
  identifier: string;
  readonly aliases: Array<string>;
}
export interface ImmutableAsset {
  readonly identifier: string;
  readonly aliases: readonly string[];
}
type InternalAsset = { identifier: string };
export const internal = (asset: InternalAsset): InternalAsset => asset;

export const assetIdentifier = (asset: AssetDto): string => asset.identifier;
export const lowerCaseDto = (asset: assetDto): string => asset.identifier;
interface assetDto {
  readonly identifier: string;
}
