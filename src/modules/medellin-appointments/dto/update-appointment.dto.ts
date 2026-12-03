import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import { IsInt } from 'class-validator';
import { CreateAppointmentDto } from './create-appointment.dto';

export class UpdateAppointmentDto extends PartialType(CreateAppointmentDto) {
  @Type(() => Number) @IsInt()
  revision!: number;
}