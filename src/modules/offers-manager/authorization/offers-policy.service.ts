import { ForbiddenException } from '@nestjs/common';
import type { ICurrentUser } from 'src/common/decorator/current-user.decorator';

export class OffersPolicyService {
  private permission(user: ICurrentUser, module: string) {
    return user.modulePermissions?.find(
      (p) => p.module === module && p.canAccess,
    );
  }
  assertRead(user: ICurrentUser) {
    if (
      user.role !== 'ADMIN' &&
      (!this.permission(user, 'OFFERS') ||
        !this.permission(user, 'OFFERS_INTERNAL'))
    )
      throw new ForbiddenException(
        'Se requiere acceso al gestor y a la información interna de Producto.',
      );
  }
  assertAction(user: ICurrentUser, action: 'create' | 'update' | 'delete') {
    this.assertRead(user);
    if (
      user.role !== 'ADMIN' &&
      !this.permission(user, 'OFFERS')?.actions?.includes(action)
    )
      throw new ForbiddenException(
        `Acción de Ofertas no autorizada: ${action}.`,
      );
  }
  isApprover(user: ICurrentUser) {
    return user.role === 'ADMIN' || !!this.permission(user, 'OFFERS_APPROVE');
  }
  session(user: ICurrentUser) {
    this.assertRead(user);
    const actions = this.permission(user, 'OFFERS')?.actions ?? [];
    return {
      userId: user.userId,
      email: user.email,
      role: this.isApprover(user) ? ('approver' as const) : ('editor' as const),
      canRead: true,
      canCreate: user.role === 'ADMIN' || actions.includes('create'),
      canUpdate: user.role === 'ADMIN' || actions.includes('update'),
      canDelete: user.role === 'ADMIN' || actions.includes('delete'),
      canApprove: this.isApprover(user),
    };
  }
  assertDelta(
    user: ICurrentUser,
    before: Record<string, any>,
    after: Record<string, any>,
  ) {
    this.assertRead(user);
    const old = new Map<string, any>(before.offers.map((o: any) => [o.id, o]));
    const next = new Map<string, any>(after.offers.map((o: any) => [o.id, o]));
    if (after.offers.some((o: any) => !old.has(o.id)))
      this.assertAction(user, 'create');
    if (before.offers.some((o: any) => !next.has(o.id)))
      this.assertAction(user, 'delete');
    const offerChanged = after.offers.some(
      (o: any) =>
        old.has(o.id) && JSON.stringify(old.get(o.id)) !== JSON.stringify(o),
    );
    const previousTombstones: string[] = before.removedPilotIds ?? [],
      nextTombstones: string[] = after.removedPilotIds ?? [];
    const additions = nextTombstones.filter(
      (id) => !previousTombstones.includes(id),
    );
    const tombstonesOnlyForDeletedIds =
      previousTombstones.every((id) => nextTombstones.includes(id)) &&
      additions.every((id) => old.has(id) && !next.has(id));
    const withoutOffers = (p: any) =>
      Object.fromEntries(
        Object.entries({
          ...p,
          version: 2,
          removedPilotIds: tombstonesOnlyForDeletedIds
            ? previousTombstones
            : (p.removedPilotIds ?? []),
          productoDefaults: p.productoDefaults ?? {},
        }).filter(([k]) => k !== 'offers'),
      );
    if (
      offerChanged ||
      JSON.stringify(withoutOffers(before)) !==
        JSON.stringify(withoutOffers(after))
    )
      this.assertAction(user, 'update');
  }
}
