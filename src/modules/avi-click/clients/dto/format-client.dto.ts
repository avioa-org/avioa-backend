import { IsObject, IsOptional } from 'class-validator';
import { FormatInputDto } from '../../shared/input.dto';

export class FormatClientsDto extends FormatInputDto {
  @IsOptional()
  @IsObject()
  choices?: Record<string, string>;
}
