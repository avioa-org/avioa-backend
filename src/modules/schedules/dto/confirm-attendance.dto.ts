import { IsInt, Max, Min } from 'class-validator';

export class ConfirmAttendanceDto {
  // Minutos efectivos, después del descanso.
  @IsInt()
  @Min(0)
  @Max(1440)
  actualMinutes!: number;
}
