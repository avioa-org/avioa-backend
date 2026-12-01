import { IsInt, IsOptional, IsString, Min } from 'class-validator';
export class CatalogSelectionDto {
  @IsString() hotelId!: string;
  @IsInt() @Min(1) packageId!: number;
  @IsOptional() @IsString() capture?: string;
  @IsOptional() @IsString() origin?: string;
  @IsOptional() @IsString() regime?: string;
}
export class DerivedOfferDto extends CatalogSelectionDto {
  @IsInt() @Min(1) expectedRevision!: number;
}
