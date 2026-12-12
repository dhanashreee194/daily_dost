import { Module } from '@nestjs/common';
import { MetricsModule } from '../metrics/metrics.module';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';

@Module({ imports: [MetricsModule], controllers: [WhatsappController], providers: [WhatsappService], exports: [WhatsappService] })
export class WhatsappModule {}
