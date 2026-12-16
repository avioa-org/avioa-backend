import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectThrottlerStorage, ThrottlerStorage } from '@nestjs/throttler';
import { envs } from 'src/config/env.config';
import { purposes, recipients } from './redactor.options';
import { GenerateDraftDto } from './dto/generate-draft.dto';
import { generateDraft, validInput } from './generate';
import OpenAI from 'openai';

@Injectable()
export class RedactorService {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  status() {
    return { configured: Boolean(envs.OPENAI_API_KEY?.trim()) };
  }

  options() {
    return { recipients, purposes };
  }

  async draft(dto: GenerateDraftDto, userId: string) {
    const key = envs.OPENAI_API_KEY?.trim();

    if (!key)
      throw new ServiceUnavailableException(
        'La redacción con IA aún no está activada. Falta conectar el servicio de IA.',
      );

    const rate = await this.storage.increment(
      `avi-click:redactor:${userId}`,
      60_000,
      10,
      60_000,
      'avi-click-redactor',
    );

    if (rate.isBlocked || rate.totalHits > 10) {
      throw new HttpException(
        'Has generado varios correos seguidos. Espera un minuto e intenta nuevamente.',
        429,
      );
    }

    console.log('dto', dto);

    if (!validInput(dto)) {
      throw new BadRequestException(
        'Selecciona el destinatario, el tipo de solicitud y escribe lo que necesitas comunicar.',
      );
    }

    const {
      recipients,
      purpose,
      idea,
      action,
      draft,
      instruction,
      clarification,
    } = dto;

    try {
      return await generateDraft(
        {
          recipients,
          purpose,
          idea,
          action,
          instruction,
          clarification,
          draft:
            action === 'create' || !draft
              ? undefined
              : { subject: draft.subject, body: draft.body, question: '' },
        },
        new OpenAI({ apiKey: envs.OPENAI_API_KEY }),
        envs.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
      );
    } catch (error) {
      throw new BadGatewayException(
        error instanceof OpenAI.APIConnectionTimeoutError
          ? 'La generación tardó más de lo esperado. Intenta nuevamente.'
          : 'No se pudo generar el correo. Intenta nuevamente.',
      );
    }
  }
}
