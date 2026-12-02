import {
  Controller,
  Get,
  Header,
  HttpException,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import {
  CurrentUser,
  type ICurrentUser,
} from 'src/common/decorator/current-user.decorator';
import { OffersManagerNativeService } from '../offers-manager.native.service';
import { originalData } from '../config/offers-data-files';
import {
  listProductGallery,
  readProductGallery,
  ProductGalleryError,
} from './product-gallery';

/** Portal JWT and the existing OFFERS + OFFERS_INTERNAL policy are mandatory for
 * every read. No public bot token, write method, or Hunter-sync dependency. */
@Controller('offers-manager/native/gallery')
@UseGuards(JwtAuthGuard)
export class ProductGalleryController {
  constructor(private readonly native: OffersManagerNativeService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async list(
    @CurrentUser() user: ICurrentUser,
    @Query() query: Record<string, unknown>,
  ) {
    // getSnapshot enforces permission before any DB read. Only approved photo metadata
    // (never Hunter offers/captures) can be used to illustrate a saved Product offer.
    const snapshot = await this.native.getSnapshot(user);
    try {
      return listProductGallery(
        snapshot,
        query,
        originalData<any[]>('hunter-hotels'),
      );
    } catch (e) {
      this.rethrow(e);
    }
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async offer(
    @CurrentUser() user: ICurrentUser,
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    const snapshot = await this.native.getSnapshot(user);
    try {
      return readProductGallery(snapshot, id, query);
    } catch (e) {
      this.rethrow(e);
    }
  }

  private rethrow(e: unknown): never {
    if (e instanceof ProductGalleryError)
      throw new HttpException(e.message, e.status);
    throw e;
  }
}
