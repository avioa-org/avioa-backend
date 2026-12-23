import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { UpdateUserDto } from './dto/update-user.dto';
import { CreateUserDto } from './dto/register.dto';
import { FormDataRequest } from 'nestjs-form-data';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  CurrentUser,
  type ICurrentUser,
} from 'src/common/decorator/current-user.decorator';
import { RequireModule } from 'src/common/decorator/modules-permission.decorator';
import { Modules } from 'src/common/enum/modules.enum';
import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { SetUserModulesDto } from './dto/set-user-modules.dto';
import { SetUsersModulesBulkDto } from './dto/set-users-modules-bulk.dto';
import { UpdateUsersAdminDto } from './dto/update-users-admin.dto';
import { FileInterceptor } from '@nestjs/platform-express';
import { ImportUsersExcelDto } from './dto/import-users-excel.dto';

@Controller('admin/users')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // =========================================================
  // RUTAS ESTÁTICAS
  // =========================================================

  @Post()
  // @RequireModule(Modules.USERS_ADMIN)
  public async register(@Body() createUserDto: CreateUserDto) {
    return await this.usersService.inviteUser(createUserDto);
  }

  @Get()
  @RequireModule(Modules.USERS_ADMIN)
  public async getAllUsers() {
    return await this.usersService.getAllUsers();
  }

  @Get('all')
  @RequireModule(Modules.USERS_ADMIN)
  public async getUsers() {
    return this.usersService.getAllUsersForNomina();
  }

  @Get('nomina')
  @RequireModule(Modules.NOMINA)
  public async getUsersForNomina() {
    return this.usersService.getAllUsersForNomina();
  }

  @Get('directory')
  public async getUserDirectory(@CurrentUser('userId') userId: string) {
    return await this.usersService.getUserDirectory(userId);
  }

  @Get('leaders')
  public async getLeaders() {
    return await this.usersService.getLeaders();
  }

  @Get('search')
  search(@Query('q') q: string, @CurrentUser('userId') userId: string) {
    return this.usersService.searchUser(q, userId);
  }

  @Get('leaders-db')
  public async getLeadersDb() {
    return await this.usersService.getLeadersDb();
  }

  @Patch('update-profile')
  @FormDataRequest()
  public async updateProfile(
    @Body() updateProfileDto: UpdateProfileDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return await this.usersService.updateProfile(updateProfileDto, user.userId);
  }

  @Post(':userId/resend-invite')
  @RequireModule(Modules.USERS_ADMIN)
  public async resendInvite(@Param('userId') userId: string) {
    return await this.usersService.resendInvite(userId);
  }

  @Get(':userId/permissions')
  @RequireModule(Modules.USERS_ADMIN)
  public async getUserPermissions(@Param('userId') userId: string) {
    return await this.usersService.getUserPermissions(userId);
  }

  @Get('areas')
  @RequireModule(Modules.USERS_ADMIN)
  public async getAreas() {
    return await this.usersService.getAreas();
  }

  @Get(':userId')
  @RequireModule(Modules.USERS_ADMIN)
  public async getUser(@Param('userId') userId: string) {
    return await this.usersService.getUser(userId);
  }

  @Put(':userId/permissions')
  @RequireModule(Modules.USERS_ADMIN)
  public async updateUserPermissions(
    @Param('userId') userId: string,
    @Body() setUserModulesDto: SetUserModulesDto,
    @CurrentUser('userId') grantedBy: string,
  ) {
    return await this.usersService.updateUserPermissions(
      userId,
      setUserModulesDto,
      grantedBy,
    );
  }

  @Put('permissions/bulk')
  @RequireModule(Modules.USERS_ADMIN)
  public async updateUsersPermissionsBulk(
    @Body() dto: SetUsersModulesBulkDto,
    @CurrentUser('userId') grantedBy: string,
  ) {
    return await this.usersService.updateUsersPermissionsBulk(dto, grantedBy);
  }

  @Patch(':userId')
  @RequireModule(Modules.USERS_ADMIN)
  public async updateUser(
    @Param('userId') userId: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    return await this.usersService.updateUser(userId, updateUserDto);
  }

  @Patch(':userId/update-admin')
  @RequireModule(Modules.USERS_ADMIN)
  public async updateUserAdministrator(
    @Param('userId') userId: string,
    @Body() updateUsersAdminDto: UpdateUsersAdminDto,
  ) {
    return await this.usersService.updateUserAdministrator(
      userId,
      updateUsersAdminDto,
    );
  }

  @Delete(':userId')
  @RequireModule(Modules.USERS_ADMIN)
  public async deleteUser(@Param('userId') userId: string) {
    return await this.usersService.deleteUser(userId);
  }

  @Post('import-excel')
  @RequireModule(Modules.USERS_ADMIN)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const ok =
          file.mimetype ===
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
          file.mimetype === 'application/vnd.ms-excel';
        cb(ok ? null : new BadRequestException('Solo .xlsx o .xls'), ok);
      },
    }),
  )
  async importExcel(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: ImportUsersExcelDto,
  ) {
    if (!file) {
      throw new BadRequestException('Debes adjuntar un archivo Excel');
    }

    return this.usersService.importFromBuffer(file.buffer, {
      legalEntity: dto.legalEntity,
    });
  }
}
