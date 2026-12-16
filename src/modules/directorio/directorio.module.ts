import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { DirectorioController } from './directorio.controller';
import { DirectorioService } from './directorio.service';
import { SupabaseStorageService } from './supabase-storage.service';

@Module({
  imports: [PrismaModule],
  controllers: [DirectorioController],
  providers: [DirectorioService, SupabaseStorageService],
})
export class DirectorioModule {}