import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import {
  RequireModule,
  RequireAction,
} from 'src/common/decorator/modules-permission.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import { CurrentUser } from 'src/common/decorator/current-user.decorator';
import type { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { MedellinAppointmentsService } from './medellin-appointments.service';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { EmailService } from 'src/infrastructure/email/email.infra';

function toActor(user: ICurrentUser) {
  const perms = (user.modulePermissions ?? []).filter((p) => p.canAccess);
  const medellin = perms.find(
    (p) => p.module === Modules.MEDELLIN_APPOINTMENTS,
  );
 
  const isManager =
    user.role === 'MANAGER' || !!medellin?.actions.includes('update');
  return { userId: user.userId, email: user.email, name: user.name, isManager };
}

@Controller('medellin-appointments')
@UseGuards(JwtAuthGuard)
export class MedellinAppointmentsController {
  constructor(private readonly service: MedellinAppointmentsService, private readonly emailService: EmailService) {}

  @Patch('settings')
  updateSettings(@Body() body: any) {
    return this.service.updateSettings(body);
  }

  @Get('board')
  board(
    @CurrentUser() user: ICurrentUser,
    @Query('date') date?: string,
    @Query('history') history?: string,
  ) {
    return this.service.getBoard(toActor(user), date, history);
  }

  @Post()
  create(@CurrentUser() user: ICurrentUser, @Body() dto: CreateAppointmentDto) {
    return this.service.create(toActor(user), dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: ICurrentUser,
    @Param('id') id: string,
    @Body() dto: UpdateAppointmentDto,
  ) {
    return this.service.update(toActor(user), id, dto);
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: ICurrentUser,
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
  ) {
    return this.service.updateStatus(toActor(user), id, dto);
  }

 @Get('test-email')
  async testEmail() {
    await this.emailService.send(
      'apoyotecnologia02@gmail.com', // El correo de prueba
      'Prueba de Correo desde Medellín',
      '<h1>¡El correo funciona!</h1><p>Este es un mensaje de prueba.</p>'
    );
    return { ok: true, message: 'Correo enviado' };
  }
}

