import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LeaveStatus } from 'generated/prisma/enums';
import { Observable } from 'rxjs';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';

@Injectable()
export class LeaveLeaderEditGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const userId = request.user?.userId;
    const role = request.user?.role;
    const leaveRequestId = request.params?.id;

    const record = await this.prisma.leaveRequest.findUnique({
      where: { leaveRequestId },
    });

    if (!record) {
      throw new NotFoundException({ message: 'Solicitud no encontrada' });
    }

    if (role !== 'ADMIN' && record.leaderId !== userId) {
      throw new ForbiddenException({
        message: 'No tienes permiso para editar esta solicitud',
      });
    }

    // if (
    //   record.status !== LeaveStatus.PENDING &&
    //   record.status !== LeaveStatus.PENDING_HR_VALIDATION
    // ) {
    //   throw new ForbiddenException({
    //     message: 'Solo puedes editar solicitudes pendientes',
    //   });
    // }

    request.leaveRecord = record;
    return true;
  }
}
