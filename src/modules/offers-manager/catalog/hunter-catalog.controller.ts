import { bridge66 } from './bridge66';
import {
  CatalogSelectionDto,
  DerivedOfferDto,
} from '../dto/catalog-selection.dto';
import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
  HttpCode,
  Header,
} from '@nestjs/common';
import {
  CurrentUser,
  type ICurrentUser,
} from 'src/common/decorator/current-user.decorator';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import {
  HunterCatalogService,
  type CatalogFilters,
} from './hunter-catalog.service';
import { HunterSyncService } from './hunter-sync.service';
import { OffersManagerNativeService } from '../offers-manager.native.service';
@Controller('offers-manager')
@UseGuards(JwtAuthGuard)
export class HunterCatalogController {
  constructor(
    private readonly catalog: HunterCatalogService,
    private readonly sync: HunterSyncService,
    private readonly offers: OffersManagerNativeService,
  ) {}
  @Get('native/catalog/v66/feed')
  @Header('Cache-Control', 'private, no-store')
  feed66(@CurrentUser() user: ICurrentUser) {
    this.offers.policy.assertRead(user);
    return bridge66(String(user.userId), 'feed');
  }

  @Post('native/catalog/v66/request')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  request66(
    @CurrentUser() user: ICurrentUser,
    @Body() body: Record<string, unknown>,
  ) {
    this.offers.policy.assertRead(user);
    return bridge66(String(user.userId), 'request', body);
  }

  @Get('native/catalog/extraordinary')
  @Header('Cache-Control', 'no-store')
  extraordinary(
    @CurrentUser() user: ICurrentUser,
    @Query('history') history?: string,
    @Query('badge') badge?: string,
  ) {
    return this.catalog.extraordinary(user, history === '1', badge === '1');
  }
  @Post('native/catalog/extraordinary/verify')
  @HttpCode(200)
  verify(
    @CurrentUser() user: ICurrentUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.catalog.verify(user, body);
  }
  @Post('native/catalog/extraordinary/activity')
  @HttpCode(200)
  activity(
    @CurrentUser() user: ICurrentUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.catalog.activity(user, body);
  }
  @Post('native/catalog/extraordinary/report')
  @HttpCode(200)
  report(
    @CurrentUser() user: ICurrentUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.catalog.report(user, body);
  }
  @Post('native/catalog/extraordinary/status')
  @HttpCode(200)
  changeAlert(
    @CurrentUser() user: ICurrentUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.catalog.changeAlert(user, body);
  }
  @Get('native/catalog')
  @Header('Cache-Control', 'no-store')
  snapshot(
    @CurrentUser() user: ICurrentUser,
    @Query() filters: CatalogFilters,
  ) {
    return this.catalog.snapshot(user, filters);
  }
  @Post('native/catalog/message')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  message(
    @CurrentUser() user: ICurrentUser,
    @Body() input: CatalogSelectionDto,
  ) {
    return this.catalog.message(user, input);
  }
  @Post('native/catalog/derived-offer')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  derived(@CurrentUser() user: ICurrentUser, @Body() input: DerivedOfferDto) {
    return this.catalog.derivedOffer(user, input);
  }
  @Get('hunter/status')
  @Header('Cache-Control', 'no-store')
  status(@CurrentUser() user: ICurrentUser) {
    this.offers.policy.assertRead(user);
    return this.sync.status();
  }
  @Post('hunter/sync')
  @Header('Cache-Control', 'no-store')
  @HttpCode(202)
  trigger(
    @CurrentUser() user: ICurrentUser,
    @Body() body: Record<string, unknown> = {},
  ) {
    this.offers.policy.assertAction(user, 'update');
    return this.sync.trigger(body?.full === true);
  }
}
