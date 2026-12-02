import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { OffersDataProvider } from '../config/offers-data.provider';
import { HunterSyncService } from './hunter-sync.service';

/** Single scheduler shared by the native catalogue and the legacy compatibility adapter. */
@Module({
  imports: [PrismaModule],
  providers: [OffersDataProvider, HunterSyncService],
  exports: [OffersDataProvider, HunterSyncService],
})
export class OffersHunterNativeSyncModule {}
