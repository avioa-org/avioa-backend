import type { Prisma } from 'generated/prisma/client';

// Apply exceptions only to inherited permissions. Explicit grants remain independent.
export function vaultAccess(userId: string, areaId: string | null) {
  const permission: Prisma.PasswordPermissionWhereInput = {
    OR: [
      { userId },
      ...(areaId
        ? [
            {
              areaId,
              masterArea: { users: { some: { userId } } },
              vault: {
                areaExceptions: { none: { userId, areaId, revokedAt: null } },
              },
            },
          ]
        : []),
    ],
  };
  const accessOr: Prisma.PasswordVaultWhereInput[] = [
    { ownerId: userId },
    { permissions: { some: permission } },
  ];
  return { permission, accessOr };
}
