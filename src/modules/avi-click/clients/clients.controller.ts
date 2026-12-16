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
import { ClientsService } from './clients.service';
import { FormatClientsDto } from './dto/format-client.dto';

@Controller('avi-click/clients')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
@RequireModule(Modules.AVI_CLICK)
export class ClientsController {
  constructor(private readonly service: ClientsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  format(@Body() dto: FormatClientsDto) {
    return this.service.format(dto);
  }
}
