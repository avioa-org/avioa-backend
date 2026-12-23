import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { ModulePermission } from 'generated/prisma/browser';
import { Role, UserStatus } from 'generated/prisma/enums';

export interface ICurrentUser {
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  role: Role;
  isLeader: boolean;
  isSupport: boolean;
  status: UserStatus;
  area: string | null;
  areaId?: string | null;
  department: string | null;
  leaderId: string | null;
  managerId: string | null;
  modulePermissions: ModulePermission[];
}

export const CurrentUser = createParamDecorator(
  (data: keyof ICurrentUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as ICurrentUser;
    return data ? user?.[data] : user;
  },
);
