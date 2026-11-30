import { Type } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class UpsertScheduledBirthdayMessageDto {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year! : number;

  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  content! : string;
}