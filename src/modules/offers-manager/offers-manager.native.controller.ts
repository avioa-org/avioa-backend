import { OfferDiagnosticsDto, OfferMessageDto } from './dto/offer-message.dto';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
  Post,
  HttpCode,
  Header,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { OffersManagerNativeService } from './offers-manager.native.service';
import {
  CurrentUser,
  type ICurrentUser,
} from 'src/common/decorator/current-user.decorator';
import { HistoryPageDto } from './dto/history-page.dto';
import { SaveOffersStateDto } from './dto/save-offers-state.dto';

@Controller('offers-manager/native')
@UseGuards(JwtAuthGuard)
export class OffersManagerNativeController {
  constructor(private readonly nativeService: OffersManagerNativeService) {}

  @Get('session')
  @Header('Cache-Control', 'no-store')
  session(@CurrentUser() user: ICurrentUser) {
    return this.nativeService.getSession(user);
  }

  @Get('state')
  @Header('Cache-Control', 'no-store')
  state(@CurrentUser() user: ICurrentUser) {
    return this.nativeService.getSnapshot(user);
  }

  @Put('state')
  @Header('Cache-Control', 'no-store')
  saveState(
    @CurrentUser() user: ICurrentUser,
    @Body() body: SaveOffersStateDto,
  ) {
    return this.nativeService.saveSnapshot(user, body);
  }

  @Get('history')
  @Header('Cache-Control', 'no-store')
  history(@CurrentUser() user: ICurrentUser) {
    return this.nativeService.getHistory(user);
  }

  @Get('history-page')
  @Header('Cache-Control', 'no-store')
  historyPage(
    @CurrentUser() user: ICurrentUser,
    @Query() query: HistoryPageDto,
  ) {
    return this.nativeService.getHistoryPage(user, query.offset);
  }

  @Post('offers/diagnostics')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  diagnostics(
    @CurrentUser() user: ICurrentUser,
    @Body() input: OfferDiagnosticsDto,
  ) {
    return this.nativeService.diagnose(user, input);
  }

  @Post('offers/message')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  message(@CurrentUser() user: ICurrentUser, @Body() input: OfferMessageDto) {
    return this.nativeService.message(user, input);
  }

  @Get('history/:revision')
  @Header('Cache-Control', 'no-store')
  historyRevision(
    @CurrentUser() user: ICurrentUser,
    @Param('revision', ParseIntPipe) revision: number,
  ) {
    return this.nativeService.getHistoryRevision(user, revision);
  }
}
