import {
  IsArray,
  IsDateString,
  IsOptional,
  IsUUID,
  IsInt,
  Min,
} from 'class-validator';

export class CloneWeekDto {
  @IsDateString()
  sourceStartDate!: string;

  @IsDateString()
  targetStartDate!: string;

  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  userIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  rotationSteps?: number;
}
