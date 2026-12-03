import { IsArray, IsOptional } from 'class-validator';

export class UpdateScheduleDto {
  @IsArray()
  @IsOptional()
  hours?: any[];

  @IsArray()
  @IsOptional()
  closedDates?: string[];
}