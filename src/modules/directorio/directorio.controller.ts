import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { RequireModule, RequireAction } from 'src/common/decorator/modules-permission.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import { DirectorioService } from './directorio.service';
import { CreateProviderDto } from './dto/create-provider.dto';

@Controller('directorio')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
export class DirectorioController {
  constructor(private readonly service: DirectorioService) {}

  @Get()
  @RequireModule(Modules.DIRECTORY)
  findAll() {
    return this.service.findAll();
  }

  @Post()
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('create')
  create(@Body() dto: CreateProviderDto) {
    return this.service.create(dto);
  }

  @Patch(':id')
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('update')
  update(@Param('id') id: string, @Body() dto: any) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('delete')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }

  @Post(':id/activity')
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('update')
  addActivity(@Param('id') id: string, @Body('text') text: string) {
    return this.service.addActivity(id, text);
  }

  @Get(':id/credentials')
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('password')
  getCredentials(@Param('id') id: string) {
    return this.service.getCredentials(id);
  }

  @Patch(':id/credentials')
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('update')
  updateCredentials(@Param('id') id: string, @Body() body: any) {
    return this.service.updateCredentials(id, body);
  }
}