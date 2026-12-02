import { ArrayNotEmpty, IsArray, IsDateString, IsUUID } from 'class-validator';

export class LiquidarHorasExtraDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID(undefined, { each: true })
  ids!: string[];

  @IsDateString()
  desde!: string;

  @IsDateString()
  hasta!: string;
}
