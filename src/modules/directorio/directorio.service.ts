import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { CreateProviderDto } from './dto/create-provider.dto';

@Injectable()
export class DirectorioService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    const providers = await this.prisma.directorioProvider.findMany({
      orderBy: { company: 'asc' },
      include: { attachments: true },
    });

    return providers.map((p) => ({
      ...p,
      stage: p.status === 'Conectado' ? 'Activo' : 'En proceso',
      address: p.address || '',
      activityLog: p.activityLog || '',
      nextActionDate: p.nextActionDate || '',
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));
  }

  async create(dto: CreateProviderDto) {
    const { stage, ...data } = dto;

    return this.prisma.directorioProvider.create({
      data: {
        ...data,
        company: data.company!,
        status: data.status || 'En proceso',
      },
    });
  }

  async update(id: string, dto: CreateProviderDto) {
    const { id: _id, createdAt, updatedAt, stage, attachments, ...data } = dto as any;

    return this.prisma.directorioProvider.update({
      where: { id },
      data: {
        ...data,

        ...(data.status && { status: data.status }),
      },
    });
  }

  async remove(id: string) {
    return this.prisma.directorioProvider.delete({ where: { id } });
  }

  async addActivity(id: string, text: string) {
    const provider = await this.prisma.directorioProvider.findUnique({
      where: { id },
    });
    if (!provider) throw new NotFoundException('Proveedor no encontrado');

    const date = new Date().toLocaleString('es-CO', {
      timeZone: 'America/Bogota',
    });
    const newLog = `[${date}] ${text}\n${provider.activityLog || ''}`.trim();

    return this.prisma.directorioProvider.update({
      where: { id },
      data: { activityLog: newLog },
    });
  }
}
