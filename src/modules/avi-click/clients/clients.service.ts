import { BadRequestException, Injectable } from '@nestjs/common';
import { AdvisorsService } from '../advisors/advisors.service';
import { FormatClientsDto } from './dto/format-client.dto';
import { formatClients } from './domain/client';

@Injectable()
export class ClientsService {
  constructor(private readonly advisors: AdvisorsService) {}

  async format(dto: FormatClientsDto) {
    const choices = dto.choices === undefined ? {} : dto.choices;
    if (
      !choices ||
      typeof choices !== 'object' ||
      Array.isArray(choices) ||
      Object.keys(choices).length > 500 ||
      !Object.entries(choices).every(
        ([key, value]) =>
          key.length <= 3000 &&
          typeof value === 'string' &&
          value.length <= 300,
      )
    ) {
      throw new BadRequestException(
        'Revisa la información y vuelve a intentarlo.',
      );
    }
    const safeChoices = Object.assign(
      Object.create(null) as Record<string, string>,
      choices,
    );
    const advisors = /\basesor(?:a)?\b/i.test(dto.input)
      ? await this.advisors.findAll()
      : [];
    return formatClients(dto.input, safeChoices, advisors);
  }
}
