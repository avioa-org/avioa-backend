import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class BulkShareVaultDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  vaultIds!: string[];

  @IsArray()
  @IsOptional()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  userIds?: string[];

  @IsArray()
  @IsOptional()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  departments?: string[];

  @IsBoolean()
  @IsOptional()
  canView = true;

  @IsBoolean()
  @IsOptional()
  canEdit = false;

  @IsBoolean()
  @IsOptional()
  canAdmin = false;
}
