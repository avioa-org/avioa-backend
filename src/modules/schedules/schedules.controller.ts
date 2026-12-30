import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  ForbiddenException,
  UseGuards,
} from '@nestjs/common';
import { SchedulesService } from './schedules.service';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { RequireModule } from 'src/common/decorator/modules-permission.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import {
  CurrentUser,
  type ICurrentUser,
} from 'src/common/decorator/current-user.decorator';
import { CreateShiftTemplateDto } from './dto/create-shift-template.dto';
import { UpdateShiftTemplateDto } from './dto/update-shift-template.dto';
import { CreateScheduleDto } from './dto/create-schedule.dto';
import { UpsertScheduleEntriesDto } from './dto/upsert-schedule-entries.dto';
import { CloneWeekDto } from './dto/clone-week.dto';
import { UpdateScheduleStatusDto } from './dto/update-schedule-status.dto';
import { ConfirmAttendanceDto } from './dto/confirm-attendance.dto';
import { ScheduleMembersDto } from './dto/schedule-members.dto';
import { Role } from 'generated/prisma/enums';

@Controller('schedules')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
@RequireModule(Modules.WORK_SCHEDULES)
export class SchedulesController {
  constructor(private readonly schedulesService: SchedulesService) {}

  @Get('employees')
  employees(@Query('search') search = '', @CurrentUser() user: ICurrentUser) {
    return this.schedulesService.searchEmployees(search, user);
  }

  @Get('owners')
  owners(@CurrentUser() user: ICurrentUser) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException();
    return this.schedulesService.listOwners();
  }

  @Get('templates')
  listTemplates(@CurrentUser() user: ICurrentUser) {
    return this.schedulesService.listTemplates(user);
  }

  @Post('templates')
  createTemplate(
    @Body() dto: CreateShiftTemplateDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.createTemplate(dto, user);
  }

  @Patch('templates/:id')
  updateTemplate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShiftTemplateDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.updateTemplate(id, dto, user);
  }

  @Delete('templates/:id')
  deleteTemplate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.deleteTemplate(id, user);
  }

  @Get()
  listSchedules(
    @CurrentUser() user: ICurrentUser,
    @Query('year', new ParseIntPipe({ optional: true })) year?: number,
    @Query('month', new ParseIntPipe({ optional: true })) month?: number,
    @Query('leaderId') leaderId?: string,
  ) {
    return this.schedulesService.listSchedules(user, { year, month, leaderId });
  }

  @Post()
  createSchedule(
    @Body() dto: CreateScheduleDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.createSchedule(dto, user);
  }

  @Get(':id')
  getScheduleDetail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.getScheduleDetail(id, user);
  }

  @Put(':id/entries')
  upsertEntries(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertScheduleEntriesDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.upsertEntries(id, dto, user);
  }

  @Post(':id/members')
  addMembers(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScheduleMembersDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.addMembers(id, dto.userIds, user);
  }

  @Delete(':id/members/:userId')
  removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.removeMember(id, userId, user);
  }

  @Delete(':id/entries/:entryId')
  deleteEntry(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.deleteEntry(id, entryId, user);
  }

  @Post(':id/clone-week')
  cloneWeek(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloneWeekDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.cloneWeek(id, dto, user);
  }

  @Patch(':id/attendance/confirm-all')
  confirmAllAttendance(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.confirmAllAttendance(id, user);
  }

  @Patch(':id/entries/:entryId/attendance')
  confirmAttendance(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: ConfirmAttendanceDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.confirmAttendance(
      id,
      entryId,
      dto.actualMinutes,
      user,
    );
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateScheduleStatusDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.schedulesService.updateStatus(id, dto.status, user);
  }
}
