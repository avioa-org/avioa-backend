import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RequireModule } from 'src/common/decorator/modules-permission.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { RedactorService } from './redactor.service';
import { GenerateDraftDto } from './dto/generate-draft.dto';
import { CurrentUser } from 'src/common/decorator/current-user.decorator';

@Controller('avi-click/redactor')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
@RequireModule(Modules.AVI_CLICK)
export class RedactorController {
  constructor(private readonly service: RedactorService) {}

  @Get()
  status() {
    return this.service.status();
  }

  @Get('options')
  options() {
    return this.service.options();
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  draft(@Body() dto: GenerateDraftDto, @CurrentUser('userId') userId: string) {
    return this.service.draft(dto, userId);
  }
}
