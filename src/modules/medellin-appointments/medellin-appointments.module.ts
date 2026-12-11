import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { MedellinAppointmentsController } from './medellin-appointments.controller';
import { MedellinAppointmentsService } from './medellin-appointments.service';
import { EmailService } from 'src/infrastructure/email/email.infra';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';
@Module({
  imports: [PrismaModule, GoogleCalendarModule],
  controllers: [MedellinAppointmentsController],
  providers: [MedellinAppointmentsService, EmailService],
  exports: [MedellinAppointmentsService],
})
export class MedellinAppointmentsModule {}