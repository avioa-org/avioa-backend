import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/infrastructure/prisma/prisma.module';
import { OrdersController } from './orders/orders.controller';
import { ClientsController } from './clients/clients.controller';
import { RedactorController } from './redactor/redactor.controller';
import { OrdersService } from './orders/orders.service';
import { ClientsService } from './clients/clients.service';
import { AdvisorsService } from './advisors/advisors.service';
import { RedactorService } from './redactor/redactor.service';

@Module({
  imports: [PrismaModule],
  controllers: [OrdersController, ClientsController, RedactorController],
  providers: [OrdersService, ClientsService, AdvisorsService, RedactorService],
})
export class AviClickModule {}
