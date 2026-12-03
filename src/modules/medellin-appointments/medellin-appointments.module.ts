import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { MedellinAppointmentsController } from './medellin-appointments.controller';
import { MedellinAppointmentsService } from './medellin-appointments.service';

@Module({
  imports: [PrismaModule],
  controllers: [MedellinAppointmentsController],
  providers: [MedellinAppointmentsService],
  exports: [MedellinAppointmentsService],
})
export class MedellinAppointmentsModule {}