import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { purposes, recipients } from '../redactor.options';

class DraftDto {
  @Transform(({ obj, key }) => obj[key])
  @IsString()
  @MaxLength(500)
  subject!: string;

  @Transform(({ obj, key }) => obj[key])
  @IsString()
  @MaxLength(12000)
  body!: string;

  @IsOptional()
  @Transform(({ obj, key }) => obj[key])
  @IsString()
  @MaxLength(2000)
  question?: string;
}

export class GenerateDraftDto {
  @IsIn([...recipients])
  recipients!: string;

  @IsIn([...purposes])
  purpose!: string;

  @Transform(({ obj, key }) => obj[key])
  @IsString()
  @Matches(/\S/)
  @MaxLength(10000)
  idea!: string;

  @IsIn(['create', 'shorten', 'rewrite'])
  action!: 'create' | 'shorten' | 'rewrite';

  @IsOptional()
  @ValidateNested()
  @Type(() => DraftDto)
  draft?: DraftDto;

  @IsOptional()
  @Transform(({ obj, key }) => obj[key])
  @IsString()
  @MaxLength(500)
  instruction?: string;

  @IsOptional()
  @Transform(({ obj, key }) => obj[key])
  @IsString()
  @MaxLength(2000)
  clarification?: string;
}
