import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
export class HistoryPageDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  offset: number = 0;
}
