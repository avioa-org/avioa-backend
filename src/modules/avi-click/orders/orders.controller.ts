import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { OrdersService } from './orders.service';
import { FormatOrderDto } from './dto/format-order.dto';

@Controller('avi-click/orders')
// JwtAuthGuard exige una sesión válida y una cuenta activa en la base de datos.
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  format(@Body() dto: FormatOrderDto) {
    return this.service.format(dto.input);
  }
}
