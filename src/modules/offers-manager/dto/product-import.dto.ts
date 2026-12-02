import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  Min,
} from 'class-validator';
/** Individual record fields are validated by the original piPrepare/Parse rules, preserving original row metadata. */
export class ProductImportDto {
  @IsInt() @Min(1) revision!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) records!: Record<
    string,
    unknown
  >[];
  @IsOptional() @IsArray() selected?: number[];
}
