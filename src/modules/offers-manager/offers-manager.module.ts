import { OffersHunterNativeSyncModule } from './catalog/hunter-sync.module';
import { OffersQueryModule } from '../offers-query/offers-query.module';
import { HunterCatalogService } from './catalog/hunter-catalog.service';
import { HunterCatalogController } from './catalog/hunter-catalog.controller';
import { OffersBackupService } from './exports/offers-backup.service';
import { Module } from '@nestjs/common';
import { OffersManagerService } from './offers-manager.service';
import { OffersManagerController } from './offers-manager.controller';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { OffersRuntimeModule } from 'src/infrastructure/offers-runtime/offers-runtime.module';
import { OffersManagerNativeController } from './offers-manager.native.controller';
import { OffersManagerNativeService } from './offers-manager.native.service';
import { ProductGalleryController } from './gallery/product-gallery.controller';

@Module({
  controllers: [
    OffersManagerController,
    OffersManagerNativeController,
    HunterCatalogController,
    ProductGalleryController,
  ],
  providers: [
    OffersManagerService,
    OffersManagerNativeService,
    HunterCatalogService,
    OffersBackupService,
  ],
  imports: [
    PrismaModule,
    OffersRuntimeModule,
    OffersHunterNativeSyncModule,
    OffersQueryModule,
  ],
})
export class OffersManagerModule {}
