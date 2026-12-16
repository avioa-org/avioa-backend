import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { envs } from 'src/config/env.config';

@Injectable()
export class SupabaseStorageService {
  private supabase: SupabaseClient;

  constructor() {
    this.supabase = createClient(envs.SUPABASE_URL, envs.SUPABASE_SECRET_KEY);
  }

  async uploadFile(bucket: string, path: string, fileBuffer: Buffer, mimetype: string): Promise<string> {
    const { data, error } = await this.supabase.storage
      .from(bucket)
      .upload(path, fileBuffer, { contentType: mimetype, upsert: true });

    if (error) {
      throw new InternalServerErrorException(`Error subiendo archivo: ${error.message}`);
    }

    const { data: publicUrlData } = this.supabase.storage
      .from(bucket)
      .getPublicUrl(data.path);

    return publicUrlData.publicUrl; 
  }

  async deleteFile(bucket: string, path: string): Promise<void> {
    const { error } = await this.supabase.storage.from(bucket).remove([path]);
    if (error) {
      throw new InternalServerErrorException(`Error eliminando archivo: ${error.message}`);
    }
  }

  async getSignedUrl(bucket: string, path: string, expiresIn = 3600): Promise<string> {
    const { data, error } = await this.supabase.storage
      .from(bucket)
      .createSignedUrl(path, expiresIn);
    if (error) throw new InternalServerErrorException(error.message);
    return data.signedUrl;
  }
}