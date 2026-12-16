import { Injectable } from '@nestjs/common';
import { formatOrder } from './domain/order';

@Injectable()
export class OrdersService {
  format(input: string) {
    return formatOrder(input);
  }
}
