import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { CreateProviderDto } from './dto/create-provider.dto';
import { SupabaseStorageService } from './supabase-storage.service';
import { envs } from 'src/config/env.config';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from 'crypto';

@Injectable()
export class DirectorioService {
  private readonly algorithm = 'aes-256-gcm';
  private readonly secret =
    process.env.DIRECTORIO_CREDENTIALS_SECRET ||
    'una-clave-larga-de-32-caracteres-minimo';

  constructor(
    private readonly prisma: PrismaService,
    private readonly supabaseStorage: SupabaseStorageService,
  ) {}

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
        ...(dto.id && { id: dto.id }),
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

  async addAttachment(providerId: string, file: Express.Multer.File) {
    const bucket = envs.SUPABASE_BUCKET_DIRECTORIO;
    const path = `${providerId}/${Date.now()}-${file.originalname}`;
    const url = await this.supabaseStorage.uploadFile(
      'directorio-adjuntos',
      path,
      file.buffer,
      file.mimetype,
    );

    return this.prisma.directorioProviderAttachment.create({
      data: {
        providerId,
        fileName: file.originalname,
        contentType: file.mimetype,
        size: file.size,
        url,
      },
    });
  }

  async listAttachments(providerId: string) {
    return this.prisma.directorioProviderAttachment.findMany({
      where: { providerId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async removeAttachment(attachmentId: string) {
    const attachment =
      await this.prisma.directorioProviderAttachment.findUnique({
        where: { id: attachmentId },
      });
    if (!attachment) throw new NotFoundException('Adjunto no encontrado');

    // Extraer el path de la URL de Supabase
    // La URL tiene el formato: https://xxx.supabase.co/storage/v1/object/public/directorio-adjuntos/directorio/providerId/filename
    const url = attachment.url;
    const bucket = envs.SUPABASE_BUCKET_DIRECTORIO;
    const path = decodeURIComponent(url.split(`/${bucket}/`)[1]); // Extrae "directorio/providerId/filename"

    if (path) {
      try {
        await this.supabaseStorage.deleteFile(bucket, path);
      } catch (error) {
        console.error('Error eliminando archivo de Supabase:', error);
        // No lanzamos error para que no falle el borrado en DB si el archivo ya no existe
      }
    }

    await this.prisma.directorioProviderAttachment.delete({
      where: { id: attachmentId },
    });
    return { ok: true };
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
