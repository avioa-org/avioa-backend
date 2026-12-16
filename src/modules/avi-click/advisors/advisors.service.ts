import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { Advisor } from '../clients/domain/client';

@Injectable()
export class AdvisorsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<Advisor[]> {
    const rows = await this.prisma.aviClickAdvisor.findMany({
      select: {
        legacyId: true,
        name: true,
        label: true,
        emails: true,
        phone: true,
      },
    });

    return rows
      .map(({ legacyId, ...row }) => ({ id: legacyId, ...row }))
      .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  }
}
