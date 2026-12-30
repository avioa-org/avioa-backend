import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import {
  CurrentExternalAgent,
  RequireAgentPermission,
} from 'src/common/decorator/agent-permission.decorator';
import { AgentPermissionGuard } from 'src/common/guards/agent-permission.guard';
import { ApiKeyGuard } from 'src/common/guards/api-key.guard';
import { ExternalQueryOnlyGuard } from 'src/common/guards/external-query-only.guard';
import { ApiActivityInterceptor } from 'src/common/interceptors/api-activity.interceptor';
import {
  ExternalModule,
  type ExternalAgentContext,
  FLIGHT_BLOCKINGS_OPERATIONS as OPS,
} from '../external-access/external-access.constants';
import type { Actor, Upload } from './contracts';
import { FlightBlockingsService } from './flight-blockings.service';
import {
  blockQuery,
  commercialBlock,
  filterBlocks,
} from './domain/block-query';
import { routeIssues } from './domain/block-route';

@Controller('external/flight-blockings')
@UseGuards(ApiKeyGuard, AgentPermissionGuard, ExternalQueryOnlyGuard)
@UseInterceptors(ApiActivityInterceptor)
export class FlightBlockingsApiController {
  constructor(private readonly service: FlightBlockingsService) {}

  private buildActor(agent: ExternalAgentContext): Actor {
    const moduleOps = agent.permissions[ExternalModule.FLIGHT_BLOCKINGS] ?? [];
    const canViewZero =
      moduleOps.includes('*') || moduleOps.includes(OPS.VIEW_ZERO_AVAILABILITY);

    return {
      email: `agent:${agent.agentName}`,
      permissions: [
        'flight-blockings:read',
        'flight-blockings:admin',
        ...(canViewZero ? ['flight-blockings:view-zero'] : []),
      ],
    };
  }

  @Get('board')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.READ)
  @Header('Cache-Control', 'private, no-store')
  getBoard(@CurrentExternalAgent() agent: ExternalAgentContext) {
    return this.service.getBoard(this.buildActor(agent));
  }

  @Get('blocks')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.READ)
  @Header('Cache-Control', 'private, no-store')
  async listBlocks(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Query() query: Record<string, unknown>,
  ) {
    const filters = this.parseFilters(query);
    const board = await this.service.getBoard(this.buildActor(agent));
    const blocks = filterBlocks<(typeof board.blocks)[number]>(
      board.blocks,
      filters,
    );
    return { total: blocks.length, blocks };
  }

  private parseFilters(query: Record<string, unknown>) {
    const result = blockQuery.safeParse(query);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Filtros inválidos.',
        errors: result.error.flatten(),
      });
    }
    return result.data;
  }

  @Get('commercial/blocks')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.READ_COMERCIAL)
  @Header('Cache-Control', 'private, no-store')
  async listCommercialBlocks(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Query() query: Record<string, unknown>,
  ) {
    if (query.code !== undefined) {
      throw new BadRequestException(
        'El filtro code no está disponible en la consulta comercial.',
      );
    }
    const filters = this.parseFilters(query);
    const board = await this.service.getBoard(this.buildActor(agent));
    const blocks = filterBlocks<(typeof board.blocks)[number]>(
      board.blocks,
      filters,
    ).map(commercialBlock);
    return { total: blocks.length, blocks };
  }

  @Get('data-quality')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.READ)
  @Header('Cache-Control', 'private, no-store')
  async getDataQuality(@CurrentExternalAgent() agent: ExternalAgentContext) {
    const board = await this.service.getBoard(this.buildActor(agent));
    const blocks = board.blocks.flatMap((block) => {
      const issues = routeIssues(block);
      return issues.length
        ? [
            {
              id: block.id,
              code: block.code,
              departDate: block.departDate,
              issues,
            },
          ]
        : [];
    });
    return { total: blocks.length, blocks };
  }

  @Get('blocks/:id')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.READ)
  @Header('Cache-Control', 'private, no-store')
  async getBlockById(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('id') id: string,
  ) {
    const board = await this.service.getBoard(this.buildActor(agent));
    const block = board.blocks.find((b) => b.id === id);
    if (!block) {
      throw new NotFoundException('Bloqueo no encontrado.');
    }
    return block;
  }

  @Post('blocks')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.SAVE_BLOCK)
  @Header('Cache-Control', 'private, no-store')
  saveBlock(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, action: 'saveBlock' },
      this.buildActor(agent),
    );
  }

  @Post('blocks/import')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.IMPORT_BLOCKS)
  @Header('Cache-Control', 'private, no-store')
  importBlocks(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, action: 'importBlocks' },
      this.buildActor(agent),
    );
  }

  @Post('blocks/import-excel')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.IMPORT_EXCEL)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  importExcel(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No se envió archivo.');
    return this.service.importFromExcel(
      file.buffer,
      `agent:${agent.agentName}`,
    );
  }

  @Delete('blocks/:id')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.DELETE_BLOCK)
  @Header('Cache-Control', 'private, no-store')
  deleteBlock(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('id') blockId: string,
    @Query('revision') revisionQuery?: string,
    @Body() body?: Record<string, unknown>,
  ) {
    const rawRevision = body?.revision ?? revisionQuery;
    const revision =
      rawRevision !== undefined ? Number(rawRevision) : undefined;
    return this.service.handleAction(
      { action: 'deleteBlock', blockId, revision },
      this.buildActor(agent),
    );
  }

  @Patch('blocks/:id/notes')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.UPDATE_NOTES)
  @Header('Cache-Control', 'private, no-store')
  updateNotes(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('id') blockId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, blockId, action: 'updateBlockNotes' },
      this.buildActor(agent),
    );
  }

  @Patch('blocks/:id/drive-inventory')
  @RequireAgentPermission(
    ExternalModule.FLIGHT_BLOCKINGS,
    OPS.ADJUST_DRIVE_INVENTORY,
  )
  @Header('Cache-Control', 'private, no-store')
  adjustDriveInventory(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('id') blockId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, blockId, action: 'adjustDriveInventory' },
      this.buildActor(agent),
    );
  }

  @Post('blocks/:id/status')
  @RequireAgentPermission(
    ExternalModule.FLIGHT_BLOCKINGS,
    OPS.COMPLETE_OR_REOPEN,
  )
  @Header('Cache-Control', 'private, no-store')
  completeOrReopen(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('id') blockId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, blockId },
      this.buildActor(agent),
    );
  }

  @Post('reservations/manual')
  @RequireAgentPermission(
    ExternalModule.FLIGHT_BLOCKINGS,
    OPS.ADD_MANUAL_RESERVATION,
  )
  @Header('Cache-Control', 'private, no-store')
  addManualReservation(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, action: 'addManualReservation' },
      this.buildActor(agent),
    );
  }

  @Delete('reservations/manual/:serviceId')
  @RequireAgentPermission(
    ExternalModule.FLIGHT_BLOCKINGS,
    OPS.DELETE_MANUAL_RESERVATION,
  )
  @Header('Cache-Control', 'private, no-store')
  deleteManualReservation(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('serviceId') serviceId: string,
    @Body() body?: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, serviceId, action: 'deleteManualReservation' },
      this.buildActor(agent),
    );
  }

  @Post('reservations/delete')
  @RequireAgentPermission(
    ExternalModule.FLIGHT_BLOCKINGS,
    OPS.DELETE_RESERVATIONS,
  )
  @Header('Cache-Control', 'private, no-store')
  deleteReservations(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, action: 'deleteReservations' },
      this.buildActor(agent),
    );
  }

  @Post('reservations/:serviceId/link')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.LINK_RESERVATION)
  @Header('Cache-Control', 'private, no-store')
  linkReservation(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('serviceId') serviceId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, serviceId, action: 'link' },
      this.buildActor(agent),
    );
  }

  @Post('reservations/:serviceId/split')
  @RequireAgentPermission(
    ExternalModule.FLIGHT_BLOCKINGS,
    OPS.SPLIT_RESERVATION,
  )
  @Header('Cache-Control', 'private, no-store')
  splitReservation(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Param('serviceId') serviceId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, serviceId, action: 'splitReservation' },
      this.buildActor(agent),
    );
  }

  @Post('reservations/review')
  @RequireAgentPermission(
    ExternalModule.FLIGHT_BLOCKINGS,
    OPS.REVIEW_RESERVATION,
  )
  @Header('Cache-Control', 'private, no-store')
  reviewReservation(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleAction(
      { ...body, action: 'reviewReservation' },
      this.buildActor(agent),
    );
  }

  @Post('files')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.UPLOAD_FILE)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 10 * 1024 * 1024,
        files: 1,
        fields: 2,
        fieldSize: 1024,
      },
    }),
  )
  uploadFile(
    @CurrentExternalAgent() agent: ExternalAgentContext,
    @UploadedFile() file: Upload | undefined,
    @Body('blockId') blockId: string,
    @Body('kind') kind: string,
  ) {
    return this.service.uploadFile(file, blockId, kind, this.buildActor(agent));
  }

  @Get('files/:id')
  @RequireAgentPermission(ExternalModule.FLIGHT_BLOCKINGS, OPS.DOWNLOAD_FILE)
  async downloadFile(@Param('id') id: string, @Res() response: Response) {
    const file = await this.service.downloadFile(id);
    response.set({
      'Content-Type': file.mime,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(Buffer.from(file.bytes));
  }
}
