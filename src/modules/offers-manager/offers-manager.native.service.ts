import type {
  OffersHistoryPage,
  ProductImportPreview,
  ProductImportCommit,
  OfferDiagnostics,
  OfferMessage,
} from './types/offers-manager.contracts';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import type {
  OffersHistoryEntry,
  OffersSession,
  OffersWorkspaceSnapshot,
  SaveOffersPayloadRequest,
} from './types/offers-manager.native.types';
import { OffersPolicyService } from './authorization/offers-policy.service';
import { OffersWorkspaceRepository } from './persistence/offers-workspace.repository';
import {
  validateWorkspace,
  parseWorkspace,
  diagnostics,
  type WorkspaceDocument,
} from './domain/offer-validator';
import {
  normalizeState,
  preserveEditableFields,
} from './domain/offer-normalizer';
import { formatAdvisorPreview } from './domain/advisor-message';
import {
  piPrepare,
  piAdopt,
  piManual,
  piTitleKey,
} from './imports/product-parser';
import { originalData } from './config/offers-data-files';
import { clearRoutePreference } from './domain/product-preferences';
import { mergeWorkspaceChanges } from './domain/workspace-concurrency';
const reviewed = originalData('reviewed-product-structures');

@Injectable()
export class OffersManagerNativeService {
  readonly policy = new OffersPolicyService();
  readonly repository: OffersWorkspaceRepository;
  constructor(private readonly prisma: PrismaService) {
    this.repository = new OffersWorkspaceRepository(prisma);
  }
  async getSession(user: ICurrentUser): Promise<OffersSession> {
    return this.policy.session(user);
  }
  async getSnapshot(user: ICurrentUser): Promise<OffersWorkspaceSnapshot> {
    this.policy.assertRead(user);
    return (await this.repository.read()) as OffersWorkspaceSnapshot;
  }
  async saveSnapshot(
    user: ICurrentUser,
    request: SaveOffersPayloadRequest,
    action: 'native-save' | 'GUARDADO' = 'native-save',
  ): Promise<OffersWorkspaceSnapshot> {
    this.policy.assertRead(user);
    const input = validateWorkspace(request?.payload);
    this.assertRevision(request?.expectedRevision, 0);
    return (await this.repository.commit(
      user,
      request.expectedRevision,
      (before, base) => {
        const candidate = base ? mergeWorkspaceChanges(base, input, before) : input;
        const after = normalizeState(before, candidate);
        this.policy.assertDelta(user, before, after);
        return after;
      },
      action,
      undefined,
      action === 'native-save',
    )) as OffersWorkspaceSnapshot;
  }
  private assertRevision(
    revision: unknown,
    minimum = 1,
  ): asserts revision is number {
    if (!Number.isInteger(revision) || Number(revision) < minimum)
      throw new BadRequestException(
        'expectedRevision debe ser un entero válido.',
      );
  }
  async getHistory(
    user: ICurrentUser,
    limit = 50,
  ): Promise<OffersHistoryEntry[]> {
    this.policy.assertRead(user);
    const rows = await this.prisma.offersAuditHistory.findMany({
      orderBy: { revision: 'desc' },
      take: Math.min(Math.max(Math.trunc(limit || 50), 1), 100),
    });
    return rows.map((row) => ({
      ...row,
      payload: parseWorkspace(row.payload),
    })) as OffersHistoryEntry[];
  }
  async getHistoryPage(
    user: ICurrentUser,
    offset: number,
  ): Promise<OffersHistoryPage> {
    this.policy.assertRead(user);
    if (!Number.isInteger(offset) || offset < 0 || offset > 100000)
      throw new BadRequestException('Offset inválido.');
    const rows = await this.prisma.offersAuditHistory.findMany({
      orderBy: { revision: 'desc' },
      skip: offset,
      take: 26,
      select: {
        revision: true,
        actor: true,
        action: true,
        createdAt: true,
        summary: true,
      },
    });
    return { items: rows.slice(0, 25), hasMore: rows.length > 25 };
  }
  async getHistoryRevision(
    user: ICurrentUser,
    revision: number,
  ): Promise<OffersHistoryEntry> {
    this.policy.assertRead(user);
    if (!Number.isInteger(revision) || revision < 1)
      throw new BadRequestException('Revisión inválida.');
    const row = await this.prisma.offersAuditHistory.findUnique({
      where: { revision },
    });
    if (!row) throw new NotFoundException(`No existe la revisión ${revision}.`);
    return {
      ...row,
      payload: parseWorkspace(row.payload),
    } as OffersHistoryEntry;
  }
  diagnose(user: ICurrentUser, input: any): OfferDiagnostics {
    this.policy.assertRead(user);
    return diagnostics(input?.offer);
  }
  message(user: ICurrentUser, input: any): OfferMessage {
    this.policy.assertRead(user);
    const offer = input?.offer;
    validateWorkspace({ offers: [offer] });
    if (
      input.variantId != null &&
      (typeof input.variantId !== 'string' ||
        !offer.variants.some((v: any) => v.id === input.variantId))
    )
      throw new BadRequestException('La variante no pertenece a la oferta.');
    if (
      input.mode != null &&
      !['ORIGINAL_EXCEL', 'ESTRUCTURADO'].includes(input.mode)
    )
      throw new BadRequestException('Modo de mensaje inválido.');
    const copy = JSON.parse(JSON.stringify(offer));
    if (input.mode) copy.messageMode = input.mode;
    let text: string;
    try {
      text = formatAdvisorPreview(
        copy,
        input.variantId ?? null,
        input.scope ?? (input.variantId ? 'selectedVariant' : 'all'),
      );
    } catch {
      throw new BadRequestException(
        'La estructura de la oferta no permite generar la vista previa.',
      );
    }
    return {
      text,
      mode:
        copy.messageMode === 'ORIGINAL_EXCEL'
          ? 'ORIGINAL_EXCEL'
          : 'ESTRUCTURADO',
    };
  }
  private prepare(input: any, current: WorkspaceDocument) {
    if (Buffer.byteLength(JSON.stringify(input ?? {})) > 8_000_000)
      throw new PayloadTooLargeException(
        'El archivo excede el tamaño permitido',
      );
    try {
      return piPrepare(input, current, reviewed.offers);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }
  async previewImport(
    user: ICurrentUser,
    input: any,
  ): Promise<ProductImportPreview> {
    this.policy.assertRead(user);
    this.assertRevision(input?.revision);
    const current = await this.repository.read();
    if (input.revision !== current.revision)
      throw new ConflictException(
        'Hay una versión más reciente. Descarga tus cambios y recarga.',
      );
    return { rows: this.prepare(input, current.payload) };
  }
  async commitImport(
    user: ICurrentUser,
    input: any,
  ): Promise<ProductImportCommit> {
    this.policy.assertRead(user);
    this.assertRevision(input?.revision);
    const created: string[] = [],
      updated: string[] = [];
    const saved = await this.repository.commit(
      user,
      input.revision,
      (current) => {
        const rows = this.prepare(input, current);
        if (
          !Array.isArray(input.selected) ||
          !input.selected.length ||
          input.selected.some(
            (i: any) => !Number.isInteger(i) || i < 0 || i >= rows.length,
          )
        )
          throw new BadRequestException(
            'Selecciona las ofertas que deseas crear.',
          );
        const selected = [...new Set<number>(input.selected)]
          .map((i) => rows[i])
          .filter((row) => !row.duplicateId);
        if (!selected.length)
          throw new ConflictException(
            'Las ofertas seleccionadas ya existen. No se crearon duplicados.',
          );
        if (selected.some((r) => !r.replaceId))
          this.policy.assertAction(user, 'create');
        if (selected.some((r) => !!r.replaceId))
          this.policy.assertAction(user, 'update');
        if (
          current.offers.length + selected.filter((r) => !r.replaceId).length >
          5000
        )
          throw new UnprocessableEntityException(
            'Se alcanzó el límite de ofertas del espacio.',
          );
        const after = JSON.parse(JSON.stringify(current)) as WorkspaceDocument;
        for (const row of selected) {
          const old = row.replaceId
            ? after.offers.find((o) => o.id === row.replaceId)
            : null;
          const offer = piAdopt(row.offer, {
            ...old,
            id: old?.id || 'PRD-IMP-' + randomUUID(),
          });
          // Preserve opaque properties of the replaced version, not just its visible fields.
          const adopted = old ? preserveEditableFields(old, offer) : offer;
          if (old) {
            after.offers = after.offers.filter(
              (o) =>
                !(piManual(o) && piTitleKey(o) === piTitleKey(adopted)) &&
                o.id !== old.id,
            );
            updated.push(adopted.id);
          } else created.push(adopted.id);
          after.offers.push(adopted);
          if (adopted.defaultForDestination && adopted.origin && adopted.dest) {
            for (const other of after.offers) {
              if (other.id !== adopted.id && other.origin === adopted.origin && other.dest === adopted.dest)
                other.defaultForDestination = false;
            }
            clearRoutePreference(after.productoDefaults ?? {}, adopted);
          }
        }
        // piAdopt confirms only selected imports; untouched offers keep their current status.
        validateWorkspace(after);
        this.policy.assertDelta(user, current, after);
        return after;
      },
      'IMPORTACIÓN PRODUCTO',
      () =>
        created.length +
        ' ofertas creadas · ' +
        updated.length +
        ' actualizadas por nombre desde texto/Excel · versiones anteriores conservadas en historial · catálogo del cazador intacto',
    );
    return { ...saved, created, updated } as ProductImportCommit;
  }
}
