import {
  ArrayNotEmpty,
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';

export class FiltrosMallasNominaDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString()
  desde!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString()
  hasta!: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsUUID()
  leaderId?: string;

  @IsOptional()
  @IsString()
  area?: string;

  @IsOptional()
  @IsString()
  legalEntity?: string;
}

export class LiquidarMallasDto extends FiltrosMallasNominaDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}
