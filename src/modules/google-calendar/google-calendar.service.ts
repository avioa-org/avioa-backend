import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { google } from 'googleapis';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { envs } from 'src/config/env.config';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from 'crypto';

@Injectable()
export class GoogleCalendarService {
  private readonly logger = new Logger(GoogleCalendarService.name);
  private readonly algorithm = 'aes-256-gcm';

  constructor(private readonly prisma: PrismaService) {}

  private getKey(): Buffer {
    return scryptSync(envs.MEDELLIN_CALENDAR_SECRET, 'salt', 32);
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

  getAuthUrl(): string {
    const oauth2Client = new google.auth.OAuth2(
      envs.GOOGLE_CALENDAR_CLIENT_ID,
      envs.GOOGLE_CALENDAR_CLIENT_SECRET,
      envs.GOOGLE_CALENDAR_REDIRECT_URI,
    );

    return oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [
        'https://www.googleapis.com/auth/calendar.events',
        'openid',
        'email',
      ],
    });
  }

  async handleCallback(code: string) {
    try {
      const oauth2Client = new google.auth.OAuth2(
        envs.GOOGLE_CALENDAR_CLIENT_ID,
        envs.GOOGLE_CALENDAR_CLIENT_SECRET,
        envs.GOOGLE_CALENDAR_REDIRECT_URI,
      );

      const { tokens } = await oauth2Client.getToken(code);
      if (!tokens.refresh_token)
        throw new BadRequestException('No se recibió el token.');

      oauth2Client.setCredentials(tokens);
      const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
      const userInfo = await oauth2.userinfo.get();
      const email = userInfo.data.email || 'Desconocido';

      const encryptedToken = this.encrypt(tokens.refresh_token);

      await this.prisma.medellinCalendarAuth.upsert({
        where: { id: 1 },
        create: { id: 1, refreshToken: encryptedToken, connectedEmail: email },
        update: { refreshToken: encryptedToken, connectedEmail: email },
      });

      this.logger.log(`Google Calendar conectado a la cuenta: ${email}`);
      return true;
    } catch (error) {
      this.logger.error('Error en el callback de Google', error);
      throw error;
    }
  }

  async getStatus() {
    const record = await this.prisma.medellinCalendarAuth.findUnique({
      where: { id: 1 },
    });
    return {
      connected: !!record,
      email: record?.connectedEmail || '',
    };
  }

  async createMeetEvent(
    fecha: string,
    hora: string,
    clientName: string,
  ): Promise<string> {
    const authRecord = await this.prisma.medellinCalendarAuth.findUnique({
      where: { id: 1 },
    });
    if (!authRecord)
      throw new BadRequestException('Google Calendar no está conectado.');

    const decryptedToken = this.decrypt(authRecord.refreshToken);

    const oauth2Client = new google.auth.OAuth2(
      envs.GOOGLE_CALENDAR_CLIENT_ID,
      envs.GOOGLE_CALENDAR_CLIENT_SECRET,
    );
    oauth2Client.setCredentials({ refresh_token: decryptedToken });

    const calendar = google.calendar({ version: 'v3', auth: oauth2Client });

    const startDateTime = new Date(`${fecha}T${hora}:00-05:00`);
    const endDateTime = new Date(startDateTime.getTime() + 60 * 60 * 1000);

    const event = await calendar.events.insert({
      calendarId: 'primary',
      conferenceDataVersion: 1,
      requestBody: {
        summary: `Cita Virtual: ${clientName}`,
        description: 'Cita agendada desde el portal de aVioa.',
        start: {
          dateTime: startDateTime.toISOString(),
          timeZone: 'America/Bogota',
        },
        end: {
          dateTime: endDateTime.toISOString(),
          timeZone: 'America/Bogota',
        },
        conferenceData: {
          createRequest: {
            requestId: `avioa-${Date.now()}-${Math.random().toString(36).substring(2)}`,
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        },
      },
    });

    return event.data.hangoutLink || '';
  }
}
