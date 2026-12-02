import { OffersQueryService } from '../offers-query/offers-query.service';
import { OffersManagerNativeService } from './offers-manager.native.service';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { type ICurrentUser } from 'src/common/decorator/current-user.decorator';
import {
  OffersRuntimeResponse,
  OffersRuntimeService,
} from 'src/infrastructure/offers-runtime/offers-runtime.service';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';

@Injectable()
export class OffersManagerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runtime: OffersRuntimeService,
    private readonly native: OffersManagerNativeService,
    private readonly queries: OffersQueryService,
  ) {}

  private permission(user: ICurrentUser, key: string) {
    return user.modulePermissions?.find((p) => p.module === key && p.canAccess);
  }

  private assertRead(user: ICurrentUser) {
    if (
      user.role !== 'ADMIN' &&
      (!this.permission(user, 'OFFERS') ||
        !this.permission(user, 'OFFERS_INTERNAL'))
    ) {
      throw new ForbiddenException(
        'Se requiere acceso al gestor y a la información interna de Producto.',
      );
    }
  }

  private assertAction(user: ICurrentUser, action: string) {
    if (
      user.role !== 'ADMIN' &&
      !this.permission(user, 'OFFERS')?.actions?.includes(action)
    ) {
      throw new ForbiddenException('Acción de Ofertas no autorizada.');
    }
  }

  getRuntimeHtml(user: ICurrentUser): Promise<string> {
    this.assertRead(user);
    return this.runtime.getHtml();
  }

  async dispatch(
    user: ICurrentUser,
    path: string,
    method: string,
    query: string,
    body: Record<string, unknown> = {},
  ): Promise<OffersRuntimeResponse> {
    this.assertRead(user);

    if (path === 'simulation/query' && method === 'POST')
      return {
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(await this.queries.search(body)),
      };

    const approver =
      user.role === 'ADMIN' || !!this.permission(user, 'OFFERS_APPROVE');

    // Shared writer: old clients keep revision/statuses wire format; new services do not execute the worker.
    if (path === 'approve')
      return {
        status: 410,
        contentType: 'application/json',
        body: JSON.stringify({
          error:
            'El flujo de estados se retiró. Guarda la oferta para actualizarla.',
        }),
      };
    if (path === 'state' && ['PUT', 'POST'].includes(method)) {
      return this.nativeResponse(async () => {
        const saved = await this.native.saveSnapshot(
          user,
          {
            expectedRevision: body.revision as number,
            payload: body.payload as any,
          },
          'GUARDADO',
        );
        return {
          revision: saved.revision,
          statuses: saved.payload.offers.map((o) => [o.id, o.status]),
        };
      });
    }
    if (path === 'product-import/preview' && method === 'POST')
      return this.nativeResponse(() => this.native.previewImport(user, body));
    if (path === 'product-import/commit' && method === 'POST')
      return this.nativeResponse(() => this.native.commitImport(user, body));

    // Reglas específicas por ruta (antes estaban en el `handle` original)
    if (method !== 'GET') {
      if (path === 'approve' && !approver) {
        throw new ForbiddenException('Se requiere permiso de aprobación.');
      }
      if (path === 'initialize') {
        return {
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error:
              'Importa primero la exportación completa del Site; no se inicializa con datos de ejemplo.',
          }),
        };
      }
      if (path === 'state') {
        await this.assertStateActions(user, body);
        method = 'PUT';
      }
      if (path === 'product-import/commit') {
        this.assertAction(user, 'create');
      }
      if (path === 'workbook-sync') {
        const current = await this.prisma.offersWorkspaceState.findUnique({
          where: { id: 1 },
        });
        return {
          status: current ? 200 : 409,
          contentType: 'application/json',
          body: JSON.stringify(
            current
              ? {
                  revision: current.revision,
                  payload: this.runtime.normalizePayload(
                    JSON.parse(current.payload),
                  ),
                  updatedAt: current.updatedAt,
                }
              : { error: 'Importa primero el respaldo completo.' },
          ),
        };
      }
    }

    return this.runtime.dispatch({
      user,
      role: approver ? 'approver' : 'editor',
      path,
      method,
      query,
      body,
    });
  }

  private async nativeResponse(
    operation: () => Promise<unknown>,
  ): Promise<OffersRuntimeResponse> {
    try {
      return {
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(await operation()),
      };
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      const response = error.getResponse();
      const message =
        typeof response === 'string' ? response : (response as any).message;
      return {
        status: error.getStatus(),
        contentType: 'application/json',
        body: JSON.stringify({
          error: Array.isArray(message) ? message.join(', ') : message,
        }),
      };
    }
  }

  private async assertStateActions(
    user: ICurrentUser,
    input: Record<string, any>,
  ) {
    const before = await this.prisma.offersWorkspaceState.findUnique({
      where: { id: 1 },
    });

    const old: any[] = before ? JSON.parse(before.payload).offers : [];
    const next: any[] = input.payload?.offers;

    if (!Array.isArray(next)) {
      throw new BadRequestException('Formato de ofertas inválido');
    }

    const oldById = new Map(old.map((o) => [o.id, o]));
    const newById = new Map(next.map((o) => [o.id, o]));

    if (next.some((o) => !oldById.has(o.id))) this.assertAction(user, 'create');
    if (
      next.some(
        (o) =>
          oldById.has(o.id) &&
          JSON.stringify(oldById.get(o.id)) !== JSON.stringify(o),
      ) ||
      JSON.stringify(input.payload.productoDefaults || {}) !==
        JSON.stringify(
          before ? JSON.parse(before.payload).productoDefaults || {} : {},
        )
    ) {
      this.assertAction(user, 'update');
    }
    if (old.some((o) => !newById.has(o.id))) this.assertAction(user, 'delete');
  }
}
