import { IsOptional, IsString } from 'class-validator';

export class CreateProviderDto {
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() nit?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() destinations?: string;
  @IsOptional() @IsString() contact?: string;
  @IsOptional() @IsString() role?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() whatsapp?: string;
  @IsOptional() @IsString() emergencyEmail?: string;
  @IsOptional() @IsString() emergencyPhone?: string;
  @IsOptional() @IsString() emergencyWhatsapp?: string;
  @IsOptional() @IsString() emergencyAdditional?: string;
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsString() connectivity?: string;
  @IsOptional() @IsString() commercialConditions?: string;
  @IsOptional() @IsString() tc?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() stage?: string;
  @IsOptional() @IsString() priority?: string;
  @IsOptional() @IsString() nextAction?: string;
  @IsOptional() @IsString() nextActionDate?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() activityLog?: string;
  @IsOptional() @IsString() paymentMethods?: string;
  @IsOptional() @IsString() creditAvailable?: string;
  @IsOptional() @IsString() creditAmount?: string;
  @IsOptional() @IsString() createdAt?: string;
  @IsOptional() @IsString() updatedAt?: string;
}