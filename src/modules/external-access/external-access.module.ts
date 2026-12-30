import { Global, Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { ApiKeyGuard } from 'src/common/guards/api-key.guard';
import { AgentPermissionGuard } from 'src/common/guards/agent-permission.guard';
import { ExternalQueryOnlyGuard } from 'src/common/guards/external-query-only.guard';
import { ApiActivityInterceptor } from 'src/common/interceptors/api-activity.interceptor';
import { ExternalAccessController } from './external-access.controller';
import { ExternalAccessService } from './external-access.service';

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [ExternalAccessController],
  providers: [
    ExternalAccessService,
    ApiKeyGuard,
    AgentPermissionGuard,
    ExternalQueryOnlyGuard,
    ApiActivityInterceptor,
  ],
  exports: [
    ExternalAccessService,
    ApiKeyGuard,
    AgentPermissionGuard,
    ExternalQueryOnlyGuard,
    ApiActivityInterceptor,
  ],
})
export class ExternalAccessModule {}
