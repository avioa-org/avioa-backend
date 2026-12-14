import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { CreateProviderDto } from './dto/create-provider.dto';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';

@Injectable()
export class DirectorioService {
  private readonly algorithm = 'aes-256-gcm';
  private readonly secret =
    process.env.DIRECTORIO_CREDENTIALS_SECRET ||
    'una-clave-larga-de-32-caracteres-minimo';

  constructor(private readonly prisma: PrismaService) {}

  private getKey(): Buffer {
    return scryptSync(this.secret, 'salt', 32);
  }

  private encrypt(text: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv(this.algorithm, this.getKey(), iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  }

  private decrypt(encryptedText: string): string {
    const [ivHex, authTagHex, encrypted] = encryptedText.split(':');
    const decipher = createDecipheriv(
      this.algorithm,
      this.getKey(),
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  }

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
    const {
      id: _id,
      createdAt,
      updatedAt,
      stage,
      attachments,
      ...data
    } = dto as any;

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

  // --- NUEVOS MÉTODOS PARA CREDENCIALES ---

  async getCredentials(id: string) {
    const provider = await this.prisma.directorioProvider.findUnique({
      where: { id },
      select: { credentials: true },
    });
    if (!provider) throw new NotFoundException('Proveedor no encontrado');

    if (!provider.credentials) {
      return { portalUrl: '', email: '', password: '' };
    }

    try {
      const decrypted = this.decrypt(provider.credentials);
      return JSON.parse(decrypted);
    } catch {
      return { portalUrl: '', email: '', password: '' };
    }
  }

  async updateCredentials(
    id: string,
    body: { portalUrl: string; email: string; password: string },
  ) {
    const provider = await this.prisma.directorioProvider.findUnique({
      where: { id },
    });
    if (!provider) throw new NotFoundException('Proveedor no encontrado');

    const encrypted = this.encrypt(
      JSON.stringify({
        portalUrl: body.portalUrl || '',
        email: body.email || '',
        password: body.password || '',
      }),
    );

    await this.prisma.directorioProvider.update({
      where: { id },
      data: { credentials: encrypted },
    });

    return { ok: true };
  }
}