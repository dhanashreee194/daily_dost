import { Module } from '@nestjs/common';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({ imports: [WhatsappModule], controllers: [SyncController], providers: [SyncService], exports: [SyncService] })
export class SyncModule {}
