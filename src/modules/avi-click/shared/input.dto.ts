import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength } from 'class-validator';

export class FormatInputDto {
  @Transform(({ obj, key }) => obj[key])
  @IsString()
  @Matches(/\S/)
  @MaxLength(30_000)
  input!: string;
}
