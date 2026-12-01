import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { OffersApiGuard } from './offers-api.guard';
import { OffersApiController } from './offers-api.controller';
import { OffersQueryService } from './offers-query.service';
import { OffersDataProvider } from '../offers-manager/config/offers-data.provider';
@Module({ imports: [PrismaModule], controllers: [OffersApiController], providers: [OffersQueryService, OffersDataProvider, OffersApiGuard], exports: [OffersQueryService] })
export class OffersQueryModule {}
