import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const REASONS = [
  'Asesoría de viaje',
  'Entrega de documentos',
  'Reserva de viaje',
] as const;
export const MODALITIES = ['Presencial', 'Virtual'] as const;

export class CreateAppointmentDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Fecha inválida' })
  date!: string;

  @Matches(/^([01]\d|2[0-3]):00$/, { message: 'Hora inválida' })
  time!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  office!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(140)
  client!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsIn(REASONS)
  reason!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  people!: number;

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  notes?: string;

  @IsIn(MODALITIES)
  modality!: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  quotation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  meetUrl?: string;
}

