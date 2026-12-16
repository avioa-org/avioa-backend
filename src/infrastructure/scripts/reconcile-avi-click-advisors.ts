import 'dotenv/config';
import { envs } from 'src/config/env.config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from 'generated/prisma/client';

const connectionString = envs.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL no esta definida');
}

const adapter = new PrismaPg({ connectionString });

const prisma = new PrismaClient({ adapter });
const normalize = (value: string | null) => value?.trim().toLowerCase() || '';

async function main() {
  const apply = process.argv.includes('--apply');
  const advisors = await prisma.aviClickAdvisor.findMany({
    select: { advisorId: true, userId: true, legacyId: true, emails: true },
  });
  const users = await prisma.user.findMany({
    where: { status: 'ACTIVE' },
    select: { userId: true, email: true },
  });
  const linked = new Set(advisors.flatMap((a) => (a.userId ? [a.userId] : [])));
  const candidates = advisors
    .filter((a) => !a.userId)
    .map((a) => ({
      advisor: a,
      matches: users.filter(
        (u) =>
          !!normalize(u.email) &&
          a.emails.some((email) => normalize(email) === normalize(u.email)),
      ),
    }));
  const proposed = candidates.flatMap(({ advisor, matches }) =>
    matches.length === 1 &&
    !linked.has(matches[0].userId) &&
    candidates.filter((c) =>
      c.matches.some((u) => u.userId === matches[0].userId),
    ).length === 1
      ? [
          {
            advisorId: advisor.advisorId,
            userId: matches[0].userId,
            legacyId: advisor.legacyId,
          },
        ]
      : [],
  );
  console.log(
    JSON.stringify(
      {
        mode: apply ? 'apply' : 'dry-run',
        total: advisors.length,
        alreadyLinked: linked.size,
        proposed: proposed.map(({ legacyId, userId }) => ({
          legacyId,
          userId,
        })),
        unresolved: candidates.length - proposed.length,
      },
      null,
      2,
    ),
  );
  if (apply) {
    await prisma.$transaction(async (tx) => {
      for (const { advisorId, userId } of proposed) {
        const changed = await tx.aviClickAdvisor.updateMany({
          where: { advisorId, userId: null },
          data: { userId },
        });
        if (changed.count !== 1)
          throw new Error(
            'El directorio cambió durante la conciliación; operación cancelada.',
          );
      }
    });
  }
}

main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : 'Error de conciliación',
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
