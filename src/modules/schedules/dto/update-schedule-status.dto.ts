import { IsEnum } from 'class-validator';
import { WorkScheduleStatus } from 'generated/prisma/enums';

export class UpdateScheduleStatusDto {
  @IsEnum(WorkScheduleStatus)
  status!: WorkScheduleStatus;
}
