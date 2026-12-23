import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  UseGuards,
  ForbiddenException,
  BadRequestException,
  ParseUUIDPipe,
  ConflictException,
} from '@nestjs/common';
import { IsString, IsBoolean, IsOptional, MaxLength } from 'class-validator';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import {
  CurrentUser,
  type ICurrentUser,
} from 'src/common/decorator/current-user.decorator';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';

class ChangeArea {
  @IsString() @MaxLength(100) name!: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
function admin(user: ICurrentUser) {
  if (user.role !== 'ADMIN') throw new ForbiddenException();
}
@Controller('areas')
@UseGuards(JwtAuthGuard)
export class AreasController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  list(@CurrentUser() user: ICurrentUser) {
    return this.db.area.findMany({
      orderBy: { name: 'asc' },
      select: {
        areaId: true,
        name: true,
        code: true,
        isActive: true,
        ...(user.role === 'ADMIN'
          ? {
              _count: { select: { users: true, grants: true, requests: true } },
            }
          : {}),
      },
    });
  }
  @Get(':id/impact')
  impact(
    @CurrentUser() user: ICurrentUser,
    @Param('id', ParseUUIDPipe) areaId: string,
  ) {
    admin(user);
    return this.db.area.findUniqueOrThrow({
      where: { areaId },
      select: {
        users: {
          select: { userId: true, name: true, status: true },
          orderBy: { name: 'asc' },
        },
        history: { orderBy: { createdAt: 'desc' } },
        exceptions: {
          where: { revokedAt: null },
          select: {
            exceptionId: true,
            reason: true,
            user: { select: { name: true } },
            vault: { select: { title: true } },
          },
        },
      },
    });
  }
  @Post()
  create(@CurrentUser() user: ICurrentUser, @Body() body: ChangeArea) {
    return this.save(user, body);
  }
  @Patch(':id')
  update(
    @CurrentUser() user: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChangeArea,
  ) {
    return this.save(user, body, id);
  }
  private async save(user: ICurrentUser, body: ChangeArea, id?: string) {
    admin(user);
    const name = body.name.trim().replace(/\s+/g, ' ').toUpperCase();
    const code = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    if (!code) throw new BadRequestException('Nombre de área inválido');
    try {
      return await this.db.$transaction(async (tx) => {
        const area = id
          ? await tx.area.update({
              where: { areaId: id },
              data: { name, isActive: body.isActive ?? undefined },
            })
          : await tx.area.create({ data: { name, code } });
        await tx.areaAudit.create({
          data: {
            areaId: area.areaId,
            actor: user.userId,
            action: id ? 'UPDATE' : 'CREATE',
            detail: { name, isActive: area.isActive },
          },
        });
        return area;
      });
    } catch (e) {
      if (e?.code === 'P2002')
        throw new ConflictException('El nombre o código ya existe');
      throw e;
    }
  }
  @Patch('exceptions/:id/revoke')
  revoke(
    @CurrentUser() user: ICurrentUser,
    @Param('id', ParseUUIDPipe) exceptionId: string,
  ) {
    admin(user);
    return this.db.$transaction(async (tx) => {
      const row = await tx.areaException.update({
        where: { exceptionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.areaAudit.create({
        data: {
          areaId: row.areaId,
          actor: user.userId,
          action: 'REVOKE_EXCEPTION',
          detail: { exceptionId, userId: row.userId, vaultId: row.vaultId },
        },
      });
      return { ok: true };
    });
  }
}
