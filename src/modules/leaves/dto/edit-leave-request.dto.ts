import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { LeaveType } from 'generated/prisma/enums';

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export class EditLeaveRequestDto {
  @IsEnum(LeaveType, {
    message: 'Tipo de ausencia inválido',
  })
  @IsOptional()
  type?: LeaveType;

  @IsOptional()
  @IsDateString({}, { message: 'startDate debe ser una fecha válida' })
  startDate?: string; // YYYY-MM-DD

  @IsOptional()
  @IsDateString({}, { message: 'endDate debe ser una fecha válida' })
  endDate?: string; // YYYY-MM-DD

  @IsOptional()
  @Matches(TIME_REGEX, { message: 'startTime debe tener formato HH:mm' })
  startTime?: string;

  @IsOptional()
  @Matches(TIME_REGEX, { message: 'endTime debe tener formato HH:mm' })
  endTime?: string;

  @IsOptional()
  @IsBoolean()
  esCompensada?: boolean;

  @IsOptional()
  @IsInt({ message: 'compensatedDays debe ser un entero' })
  @Min(1, { message: 'Debes compensar al menos 1 día' })
  @Type(() => Number)
  compensatedDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsUrl({}, { message: 'attachmentUrl debe ser una URL válida' })
  attachmentUrl?: string;
}
