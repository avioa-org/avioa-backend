import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { QueueModule } from './infrastructure/queue/queue.module';
import { CronModule } from './jobs/cron.module';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { PagoTotalModule } from './modules/pago-total/pago-total.module';
import { BullModule } from '@nestjs/bullmq';
import { envs } from './config/env.config';
import { HealthModule } from './modules/health/health.module';
import { AlertaReservasModule } from './modules/alerta-reservas/alerta-reservas.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/admin/users/users.module';
import { PointsModule } from './modules/points/points.module';
import { OvertimeModule } from './modules/overtime/overtime.module';
import { WebsocketsModule } from './modules/websockets/websockets.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { HttpThrottlerGuard } from './common/guards/http-throttler.guard';
import { FormsModule } from './modules/forms/forms.module';
import { LeavesModule } from './modules/leaves/leaves.module';
import { GoogleModule } from './modules/google/google.module';
import { PasswordVaultModule } from './modules/password-vault/password-vault.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { FeedModule } from './modules/feed/feed.module';
import { CotizadorModule } from './modules/cotizador/cotizador.module';
import { EquipmentLoansModule } from './modules/equipment-loans/equipment-loans.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { CesantiasModule } from './modules/cesantias/cesantias.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { NominaModule } from './modules/nomina/nomina.module';
import { BirthdaysModule } from './modules/birthdays/birthdays.module';
import { CertificadosModule } from './modules/certificados/certificados.module';
import { VuelosModule } from './modules/vuelos/vuelos.module';
import { TransfersModule } from './modules/transfers/transfers.module';
import { AuxiliaryOperationalModule } from './modules/auxiliary-operational/auxiliary-operational.module';
import { CommercialModule } from './modules/commercial/commercial.module';
import { TutorialModule } from './modules/tutorial/tutorial.module';
import { GmailWebhookModule } from './modules/gmail-webhook/gmail-webhook.module';
import { FlightBlockingsModule } from './modules/flight-blockings/flight-blockings.module';
import { OffersManagerModule } from './modules/offers-manager/offers-manager.module';
import { CommercialRatesModule } from './modules/commercial/rates/commercial-rates.module';
import { OffersRuntimeModule } from './infrastructure/offers-runtime/offers-runtime.module';
import { MedellinAppointmentsModule } from './modules/medellin-appointments/medellin-appointments.module';
import { DirectorioModule } from './modules/directorio/directorio.module';
import { GoogleCalendarModule } from './modules/google-calendar/google-calendar.module';
import { AviClickModule } from './modules/avi-click/avi-click.module';
import { ExternalAccessModule } from './modules/external-access/external-access.module';
import { SchedulesModule } from './modules/schedules/schedules.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 120,
      },
    ]),
    QueueModule,
    CronModule,
    PrismaModule,
    PagoTotalModule,
    BullModule.forRoot({
      connection: {
        url: envs.REDIS_URL,
      },
    }),
    HealthModule,
    AlertaReservasModule,
    DocumentsModule,
    WebsocketsModule,
    AuthModule,
    UsersModule,
    PointsModule,
    OvertimeModule,
    FormsModule,
    LeavesModule,
    GoogleModule,
    PasswordVaultModule,
    NotificationsModule,
    FeedModule,
    CotizadorModule,
    EquipmentLoansModule,
    KnowledgeModule,
    CesantiasModule,
    MaintenanceModule,
    NominaModule,
    BirthdaysModule,
    CertificadosModule,
    VuelosModule,
    TransfersModule,
    AuxiliaryOperationalModule,
    CommercialModule,
    TutorialModule,
    GmailWebhookModule,
    FlightBlockingsModule,
    CommercialRatesModule,
    OffersManagerModule,
    OffersRuntimeModule,
    MedellinAppointmentsModule,
    DirectorioModule,
    GoogleCalendarModule,
    AviClickModule,
    ExternalAccessModule,
    SchedulesModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: HttpThrottlerGuard,
    },
  ],
})
export class AppModule {}
