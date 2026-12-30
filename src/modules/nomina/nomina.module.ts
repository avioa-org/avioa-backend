import { Module } from '@nestjs/common';
import { NominaService } from './nomina.service';
import { NominaController } from './nomina.controller';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { NominaExportService } from './nomina-export.service';
import { MallasNominaService } from './mallas-nomina.service';

@Module({
  imports: [PrismaModule],
  controllers: [NominaController],
  providers: [NominaService, NominaExportService, MallasNominaService],
  exports: [NominaService, NominaExportService],
})
export class NominaModule {}
