import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { ExternalAgentContext } from 'src/modules/external-access/external-access.constants';

export const AGENT_MODULE_KEY = 'agent_module';
export const AGENT_OPERATION_KEY = 'agent_operation';

export const RequireAgentPermission = (module: string, operation: string) =>
  applyDecorators(
    SetMetadata(AGENT_MODULE_KEY, module),
    SetMetadata(AGENT_OPERATION_KEY, operation),
  );

export const CurrentExternalAgent = createParamDecorator(
  (
    data: keyof ExternalAgentContext | undefined,
    ctx: ExecutionContext,
  ): ExternalAgentContext | ExternalAgentContext[keyof ExternalAgentContext] | undefined => {
    const request = ctx.switchToHttp().getRequest();
    const agent = request.externalAgent as ExternalAgentContext | undefined;
    if (!agent) return undefined;
    return data ? agent[data] : agent;
  },
);
