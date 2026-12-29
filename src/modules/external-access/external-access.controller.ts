import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from 'src/common/decorator/current-user.decorator';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ValidateAdminGuard } from 'src/common/guards/validate-admin.guard';
import {
  CreateApiKeyDto,
  CreateExternalAgentDto,
  QueryApiAccessLogsDto,
  SetAgentPermissionsDto,
  UpdateExternalAgentDto,
} from './dto/external-access.dto';
import { ExternalAccessService } from './external-access.service';

@Controller('external-access')
@UseGuards(JwtAuthGuard, ValidateAdminGuard)
export class ExternalAccessController {
  constructor(private readonly service: ExternalAccessService) {}

  @Get('catalog')
  getCatalog() {
    return this.service.getCatalog();
  }

  @Post('agents')
  createAgent(
    @Body() dto: CreateExternalAgentDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.createAgent(dto, userId);
  }

  @Get('agents')
  listAgents() {
    return this.service.listAgents();
  }

  @Get('agents/:agentId')
  getAgent(@Param('agentId', ParseUUIDPipe) agentId: string) {
    return this.service.getAgent(agentId);
  }

  @Patch('agents/:agentId')
  updateAgent(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Body() dto: UpdateExternalAgentDto,
  ) {
    return this.service.updateAgent(agentId, dto);
  }

  @Delete('agents/:agentId')
  deleteAgent(@Param('agentId', ParseUUIDPipe) agentId: string) {
    return this.service.deleteAgent(agentId);
  }

  @Post('agents/:agentId/keys')
  createApiKey(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Body() dto: CreateApiKeyDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.service.createApiKey(agentId, dto, userId);
  }

  @Post('keys/:apiKeyId/revoke')
  revokeApiKey(@Param('apiKeyId', ParseUUIDPipe) apiKeyId: string) {
    return this.service.revokeApiKey(apiKeyId);
  }

  @Put('agents/:agentId/permissions')
  setAgentPermissions(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Body() dto: SetAgentPermissionsDto,
  ) {
    return this.service.setAgentPermissions(agentId, dto);
  }

  @Get('logs')
  queryLogs(@Query() query: QueryApiAccessLogsDto) {
    return this.service.queryLogs(query);
  }
}
