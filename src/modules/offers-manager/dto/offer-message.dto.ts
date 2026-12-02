import { IsIn, IsObject, IsOptional, IsString } from 'class-validator';
export class OfferDiagnosticsDto {
  @IsObject() offer!: Record<string, any>;
}
export class OfferMessageDto extends OfferDiagnosticsDto {
  @IsOptional() @IsString() variantId?: string | null;
  @IsOptional() @IsIn(['ORIGINAL_EXCEL', 'ESTRUCTURADO']) mode?:
    'ORIGINAL_EXCEL' | 'ESTRUCTURADO';
  @IsOptional() @IsIn(['all', 'selectedVariant']) scope?:
    'all' | 'selectedVariant';
}
