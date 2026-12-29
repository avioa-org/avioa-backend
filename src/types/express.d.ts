import 'express-serve-static-core';
import type { ExternalAgentContext } from 'src/modules/external-access/external-access.constants';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
    externalAgent?: ExternalAgentContext;
  }
}
