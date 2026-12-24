import { Type } from 'class-transformer';
import {
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

class PermissionDelta {
  @IsOptional() @IsArray() @IsString({ each: true })
  modules?: string[];

  @IsOptional() @IsObject()
  actions?: Record<string, string[]>;
}

export class SetUsersModulesBulkDto {

  @IsOptional() @IsArray() @IsString({ each: true })
  modules?: string[];

  @IsOptional() @IsObject()
  actions?: Record<string, string[]>;

 
  @IsOptional() @ValidateNested() @Type(() => PermissionDelta)
  add?: PermissionDelta;

  @IsOptional() @ValidateNested() @Type(() => PermissionDelta)
  remove?: PermissionDelta;


  @IsOptional() @IsArray() @IsString({ each: true })
  userIds?: string[];

  @IsOptional() @IsString()
  area?: string;
}