import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

export const STATUSES = ['Confirmada', 'En espera', 'En atención', 'Atendida', 'No asistió', 'Cancelada'] as const;

export class UpdateStatusDto {
  @Type(() => Number) @IsInt()
  revision!: number;

  @IsIn(STATUSES)
  status!: string;

  @IsOptional() @IsString() @MaxLength(1500)
  receptionNote?: string;
}