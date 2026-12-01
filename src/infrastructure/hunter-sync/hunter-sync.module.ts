import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { OffersHunterNativeSyncModule } from '../../modules/offers-manager/catalog/hunter-sync.module';
import { HunterSyncService } from './hunter-sync.service';

@Module({ imports: [PrismaModule, OffersHunterNativeSyncModule], providers: [HunterSyncService], exports: [HunterSyncService] })
export class HunterSyncModule {}
