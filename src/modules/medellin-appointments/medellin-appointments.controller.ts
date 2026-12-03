import {
  Body, Controller, Get, Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { RequireModule, RequireAction } from 'src/common/decorator/modules-permission.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import { CurrentUser } from 'src/common/decorator/current-user.decorator';
import type { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { MedellinAppointmentsService } from './medellin-appointments.service';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { UpdateScheduleDto } from './dto/update-schedule.dto';

function toActor(user: ICurrentUser) {
  const perms = (user.modulePermissions ?? []).filter((p) => p.canAccess);
  const medellin = perms.find((p) => p.module === Modules.MEDELLIN_APPOINTMENTS);
  // Es manager si es ADMIN o si tiene la acción 'update' en este módulo
  const isManager = user.role === 'ADMIN' || !!medellin?.actions.includes('update');
  return { userId: user.userId, email: user.email, name: user.name, isManager };
}

@Controller('medellin-appointments')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
export class MedellinAppointmentsController {
  constructor(private readonly service: MedellinAppointmentsService) {}

    
  @Patch('settings')
  @RequireModule(Modules.MEDELLIN_APPOINTMENTS)
  @RequireAction('update')
  updateSettings(@Body() body: any) { // <-- Recibimos como any
    return this.service.updateSettings(body);
  }

  @Get('board')
  @RequireModule(Modules.MEDELLIN_APPOINTMENTS)
  board(@CurrentUser() user: ICurrentUser, @Query('date') date?: string, @Query('history') history?: string) {
    return this.service.getBoard(toActor(user), date, history);
  }

  @Post()
  @RequireModule(Modules.MEDELLIN_APPOINTMENTS)
  @RequireAction('create')
  create(@CurrentUser() user: ICurrentUser, @Body() dto: CreateAppointmentDto) {
    return this.service.create(toActor(user), dto);
  }

  @Patch(':id')
  @RequireModule(Modules.MEDELLIN_APPOINTMENTS)
  @RequireAction('update')
  update(@CurrentUser() user: ICurrentUser, @Param('id') id: string, @Body() dto: UpdateAppointmentDto) {
    return this.service.update(toActor(user), id, dto);
  }

  @Patch(':id/status')
  @RequireModule(Modules.MEDELLIN_APPOINTMENTS)
  updateStatus(@CurrentUser() user: ICurrentUser, @Param('id') id: string, @Body() dto: UpdateStatusDto) {
    return this.service.updateStatus(toActor(user), id, dto);
  }

}