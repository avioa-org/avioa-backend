import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ClientsService } from './clients.service';
import { FormatClientsDto } from './dto/format-client.dto';

@Controller('avi-click/clients')
// JwtAuthGuard exige una sesión válida y una cuenta activa en la base de datos.
@UseGuards(JwtAuthGuard)
export class ClientsController {
  constructor(private readonly service: ClientsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  format(@Body() dto: FormatClientsDto) {
    return this.service.format(dto);
  }
}
