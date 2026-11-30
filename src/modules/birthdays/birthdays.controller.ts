import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { BirthdaysService } from './birthdays.service';
import { CurrentUser } from 'src/common/decorator/current-user.decorator';
import { RequireModule } from 'src/common/decorator/modules-permission.decorator';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { Modules } from 'src/common/enum/modules.enum';
import { UpsertScheduledBirthdayMessageDto } from './dto/upsert-scheduled-birthday-message.dto';
import { GetMonthBirthdaysQuery } from './dto/get-month-birthdays.query';

@Controller('birthdays')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
export class BirthdaysController {
  constructor(private readonly birthdayService: BirthdaysService) {}

  //Cumpleañero (modal)
  @Get('me')
  getMyStatus(@CurrentUser('userId') userId: string) {
    return this.birthdayService.getMyBirthdayStatus(userId);
  }

  @Post('me/seen')
  markSeen(@CurrentUser('userId') userId: string) {
    return this.birthdayService.markCelebrationSeen(userId);
  }

  
  @Post('run-now')
  @RequireModule(Modules.BIRTHDAYS)
  runNow() {
    return this.birthdayService.generateBirthdayPostsForToday();
  }

  //Gestión RRHH 
  @Get('month')
  @RequireModule(Modules.MANAGE_BIRTHDAY)
  getMonth(@Query() query: GetMonthBirthdaysQuery) {
    return this.birthdayService.getMonthBirthdays(query.month, query.year);
  }

  @Put('scheduled/:userId')
  @RequireModule(Modules.MANAGE_BIRTHDAY)
  upsertScheduled(
    @Param('userId') userId: string,
    @Body() body: UpsertScheduledBirthdayMessageDto,
    @CurrentUser('userId') createdById: string,
  ) {
    return this.birthdayService.upsertScheduledMessage({
      userId,
      year: body.year,
      content: body.content,
      createdById,
    });
  }

  @Delete('scheduled/:userId')
  @RequireModule(Modules.MANAGE_BIRTHDAY)
  deleteScheduled(
    @Param('userId') userId: string,
    @Query('year') year: string,
  ) {
    return this.birthdayService.deleteScheduledMessage(
      userId,
      parseInt(year, 10),
    );
  }
}