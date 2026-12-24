import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import {
  RequireModule,
  RequireAction,
} from 'src/common/decorator/modules-permission.decorator';
import { CurrentUser } from 'src/common/decorator/current-user.decorator';
import type { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import { DirectorioService } from './directorio.service';
import { CreateProviderDto } from './dto/create-provider.dto';
import { UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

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

  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file'))
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('update')
  async uploadAttachment(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.service.addAttachment(id, file);
  }

  @Get(':id/attachments')
  @RequireModule(Modules.DIRECTORY)
  listAttachments(@Param('id') id: string) {
    return this.service.listAttachments(id);
  }

  @Delete('attachments/:attachmentId')
  @RequireModule(Modules.DIRECTORY)
  @RequireAction('delete')
  removeAttachment(@Param('attachmentId') attachmentId: string) {
    return this.service.removeAttachment(attachmentId);
  }

  @Get('can-see-credentials')
  @RequireModule(Modules.DIRECTORY)
  canSeeCredentials(@CurrentUser() user: ICurrentUser) {
    const perms = user.modulePermissions?.find(
      (p) => p.module === Modules.DIRECTORY,
    );
    return { 
      canSee: perms?.actions?.includes('password') ?? false,
      canEdit: perms?.actions?.includes('update') ?? false,
      canDelete: perms?.actions?.includes('delete') ?? false,
     };
  }
}
