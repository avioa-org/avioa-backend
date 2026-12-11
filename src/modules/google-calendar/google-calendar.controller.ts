import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { GoogleCalendarService } from './google-calendar.service';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { Public } from 'src/common/decorator/public.decorator';
@Controller('medellin-appointments/oauth')
export class GoogleCalendarController {
  constructor(private readonly calendarService: GoogleCalendarService) {}

  // Ruta que el admin visita para conectar su cuenta
  @Get('connect')
  @UseGuards(JwtAuthGuard)
  async connect(@Res() res: Response) {
    const url = this.calendarService.getAuthUrl();
    return res.redirect(url);
  }

  // Callback que responde a Google
  @Get('callback')
  @Public()
  async callback(@Query('code') code: string, @Res() res: Response) {
    try {
      await this.calendarService.handleCallback(code);
      // Ajusta la URL de redirección a donde quieras que vuelva el usuario en el frontend
      return res.redirect('https://portal-avioa.vercel.app/comercial/citas-medellin?connected=true');
    } catch (error) {
      return res.redirect('https://portal-avioa.vercel.app/comercial/citas-medellin?connected=false');
    }
  }
}