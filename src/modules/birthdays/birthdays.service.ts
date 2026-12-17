import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { FeedService } from '../feed/feed.service';
import { FeedGateway } from '../feed/feed.gateway';
import { Cron, CronExpression } from '@nestjs/schedule';
import { envs } from 'src/config/env.config';
import { DEFAULT_TEMPLATES } from './birthday-template';

@Injectable()
export class BirthdaysService {
  private readonly logger = new Logger(BirthdaysService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly feedService: FeedService,
    private readonly feedGateway: FeedGateway,
  ) {}

  // @Cron(CronExpression.EVERY_DAY_AT_9AM, {
  //   timeZone: 'America/Bogota',
  //   name: 'daily-birthdays',
  // })
  // async handleDailyBirthdays() {
  //   this.logger.log('[cron] Iniciando proceso de cumpleaños...');
  //   try {
  //     const results = await this.generateBirthdayPostsForToday();
  //     this.logger.log(
  //       `[cron] Procesados ${results.created} cumpleaños nuevos (${results.skipped}) ya existían`,
  //     );
  //   } catch (error) {
  //     this.logger.error('[cron] Error procesando cumpleaños', error as any);
  //   }
  // }

  async generateBirthdayPostsForToday(): Promise<{
    created: number;
    skipped: number;
  }> {
    const today = this.startOfToday();
    const tomorrow = this.endOfToday();

    const birthdays = await this.prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        isUserTest: false,
        birthDate: { not: null },
      },
      select: {
        userId: true,
        name: true,
        department: true,
        position: true,
        birthDate: true,
      },
    });

    const todayBirthdays = birthdays.filter((u) => {
      const d = new Date(u.birthDate!);
      return (
        d.getUTCDate() === today.getUTCDate() &&
        d.getUTCMonth() === today.getUTCMonth()
      );
    });

    let created = 0;
    let skipped = 0;

    for (const user of todayBirthdays) {
      const existing = await this.prisma.feedPost.findFirst({
        where: {
          type: 'BIRTHDAY',
          recognizedUserId: user.userId,
          deletedAt: null,
          createdAt: { gte: today, lt: tomorrow },
        },
        select: { feedPostId: true },
      });

      if (existing) {
        skipped++;
        continue;
      }

      const post = await this.createBirthdayPost(user);
      created++;
      this.feedGateway.emitNewPost(post);
    }

    return { created, skipped };
  }

  async getMyBirthdayStatus(userId: string) {
    const today = this.startOfToday();
    const tomorrow = this.endOfToday();

    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: {
        userId: true,
        name: true,
        birthDate: true,
        birthdayCelebrationSeenAt: true,
      },
    });

    if (!user || !user.birthDate) {
      return { isBirthday: false, alreadySeen: true };
    }

    const d = new Date(user.birthDate);
    const isBirthday =
      d.getUTCDate() === today.getUTCDate() &&
      d.getUTCMonth() === today.getUTCMonth();

    if (!isBirthday) {
      return { isBirthday: false, alreadySeen: true };
    }

    const alreadySeen =
      user.birthdayCelebrationSeenAt != null &&
      user.birthdayCelebrationSeenAt >= today;

    const post = await this.prisma.feedPost.findFirst({
      where: {
        type: 'BIRTHDAY',
        recognizedUserId: userId,
        deletedAt: null,
        createdAt: { gte: today, lt: tomorrow },
      },
      select: { feedPostId: true },
    });

    return {
      isBirthday: true,
      alreadySeen,
      feedPostId: post?.feedPostId ?? null,
      firstName: user.name.split(' ')[0],
    };
  }

  async markCelebrationSeen(userId: string) {
    await this.prisma.user.update({
      where: { userId },
      data: { birthdayCelebrationSeenAt: new Date() },
    });
    return { success: true };
  }

  // ============================================================
  // GESTIÓN (RRHH) — listar mes + CRUD mensajes programados
  // ============================================================
  async getMonthBirthdays(month: number, year: number) {
    const users = await this.prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        isUserTest: false,
        birthDate: { not: null },
      },
      select: {
        userId: true,
        name: true,
        department: true,
        position: true,
        avatarUrl: true,
        birthDate: true,
      },
    });

    const filtered = users
      .filter((u) => {
        const d = new Date(u.birthDate!);
        return d.getUTCMonth() + 1 === month;
      })
      .sort((a, b) => {
        const da = new Date(a.birthDate!).getUTCDate();
        const db = new Date(b.birthDate!).getUTCDate();
        return da - db;
      });

    const userIds = filtered.map((u) => u.userId);

    const [scheduled, posts] = await Promise.all([
      this.prisma.scheduledBirthdayMessage.findMany({
        where: { userId: { in: userIds }, year },
      }),
      this.prisma.feedPost.findMany({
        where: {
          type: 'BIRTHDAY',
          recognizedUserId: { in: userIds },
          deletedAt: null,
          createdAt: {
            gte: new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0)),
            lt: new Date(Date.UTC(year, month, 1, 0, 0, 0, 0)),
          },
        },
        select: {
          feedPostId: true,
          recognizedUserId: true,
          createdAt: true,
          content: true,
        },
      }),
    ]);

    const scheduledMap = new Map(scheduled.map((s) => [s.userId, s] as const));
    const postsMap = new Map(
      posts
        .filter((p) => p.recognizedUserId)
        .map((p) => [p.recognizedUserId as string, p] as const),
    );

    const now = new Date();
    const isCurrentMonth =
      now.getUTCMonth() + 1 === month && now.getUTCFullYear() === year;

    return filtered.map((u) => {
      const day = new Date(u.birthDate!).getUTCDate();
      const alreadyPassed = isCurrentMonth && day < now.getUTCDate();
      const published = postsMap.get(u.userId) ?? null;
      const scheduledMsg = scheduledMap.get(u.userId) ?? null;

      return {
        userId: u.userId,
        name: u.name,
        department: u.department,
        position: u.position,
        avatarUrl: u.avatarUrl,
        birthDate: u.birthDate,
        day,
        year,
        month,
        alreadyPassed,
        scheduledMessage: scheduledMsg
          ? {
              scheduledBirthdayMessageId:
                scheduledMsg.scheduledBirthdayMessageId,
              content: scheduledMsg.content,
              createdAt: scheduledMsg.createdAt,
              updatedAt: scheduledMsg.updatedAt,
            }
          : null,
        publishedPost: published
          ? {
              feedPostId: published.feedPostId,
              content: published.content,
              createdAt: published.createdAt,
            }
          : null,
      };
    });
  }

  async upsertScheduledMessage(params: {
    userId: string;
    year: number;
    content: string;
    createdById: string;
  }) {
    const user = await this.prisma.user.findUnique({
      where: { userId: params.userId },
      select: { userId: true },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    return this.prisma.scheduledBirthdayMessage.upsert({
      where: {
        userId_year: { userId: params.userId, year: params.year },
      },
      create: {
        userId: params.userId,
        year: params.year,
        content: params.content,
        createdById: params.createdById,
      },
      update: {
        content: params.content,
      },
    });
  }

  async deleteScheduledMessage(userId: string, year: number) {
    await this.prisma.scheduledBirthdayMessage.deleteMany({
      where: { userId, year },
    });
    return { success: true };
  }

  // Create post
  private async createBirthdayPost(user: {
    userId: string;
    name: string;
    department: string | null;
    position: string | null;
  }) {
    const content = await this.resolveContentForUser(user);
    const authorId = await this.resolveSystemAuthorId();

    const post = await this.prisma.feedPost.create({
      data: {
        authorId,
        type: 'BIRTHDAY',
        content,
        recognizedUserId: user.userId,
        images: [],
      },
      include: {
        author: {
          select: {
            userId: true,
            name: true,
            avatarUrl: true,
            role: true,
          },
        },
        recognizedUser: {
          select: {
            userId: true,
            name: true,
            avatarUrl: true,
            role: true,
          },
        },
        _count: { select: { reactions: true } },
        reactions: [] as any,
        comments: [] as any,
      },
    });

    return this.feedService['mapPost'](post, authorId);
  }

  /**
   * Si RRHH dejó un mensaje programado para (userId, año actual),
   * se usa ese texto. Si no, se elige un template aleatorio.
   * Ambos pasan por el reemplazo de placeholders.
   */
  private async resolveContentForUser(user: {
    userId: string;
    name: string;
    department: string | null;
    position: string | null;
  }): Promise<string> {
    const currentYear = new Date().getFullYear();

    const scheduled = await this.prisma.scheduledBirthdayMessage.findUnique({
      where: {
        userId_year: { userId: user.userId, year: currentYear },
      },
      select: { content: true },
    });

    const raw = scheduled?.content ?? (await this.pickRandomTemplate());
    return this.applyPlaceholders(raw, user);
  }

  private async pickRandomTemplate(): Promise<string> {
    const dbTemplates = await this.prisma.birthdayTemplate.findMany({
      where: { isActive: true },
    });

    const pool =
      dbTemplates.length > 0
        ? dbTemplates.map((t) => t.body)
        : DEFAULT_TEMPLATES.map((t) => t.body);

    return pool[Math.floor(Math.random() * pool.length)];
  }

  private applyPlaceholders(
    raw: string,
    user: { name: string; department: string | null; position: string | null },
  ): string {
    const firstName = user.name.split(' ')[0];
    return raw
      .replaceAll('{name}', user.name)
      .replaceAll('{firstName}', firstName)
      .replaceAll('{department}', user.department ?? 'la compañía')
      .replaceAll('{position}', user.position ?? '');
  }

  private async resolveSystemAuthorId(): Promise<string> {
    if (envs.BIRTHDAY_SYSTEM_USER_ID) return envs.BIRTHDAY_SYSTEM_USER_ID;

    const rrhh = await this.prisma.user.findFirst({
      where: { role: 'RRHH', status: 'ACTIVE', isLeader: true },
      select: { userId: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!rrhh) {
      throw new Error(
        'No hay usuario RRHH líder para usar como autor de posts de cumpleaños. Configura BIRTHDAY_SYSTEM_USER_ID',
      );
    }

    return rrhh.userId;
  }

  // Fechas (Rolotá)

  private startOfToday(): Date {
    return this.startOfTodayInBogota();
  }

  private endOfToday(): Date {
    const start = this.startOfTodayInBogota();
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);
    end.setUTCMilliseconds(end.getUTCMilliseconds() - 1);
    return end;
  }

  private startOfTodayInBogota(): Date {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = fmt.formatToParts(now);
    const y = Number(parts.find((p) => p.type === 'year')!.value);
    const m = Number(parts.find((p) => p.type === 'month')!.value);
    const d = Number(parts.find((p) => p.type === 'day')!.value);
    // Bogotá = UTC-5 fijo (sin DST)
    return new Date(Date.UTC(y, m - 1, d, 5, 0, 0, 0));
  }
}
