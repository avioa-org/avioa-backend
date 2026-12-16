import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RequireModule } from 'src/common/decorator/modules-permission.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { OrdersService } from './orders.service';
import { FormatOrderDto } from './dto/format-order.dto';

@Controller('avi-click/orders')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
@RequireModule(Modules.AVI_CLICK)
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  format(@Body() dto: FormatOrderDto) {
    return this.service.format(dto.input);
  }
}
