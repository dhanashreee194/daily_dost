import { Module } from '@nestjs/common';
import { MetricsModule } from '../metrics/metrics.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({ imports: [MetricsModule, WhatsappModule], controllers: [SyncController], providers: [SyncService], exports: [SyncService] })
export class SyncModule {}
