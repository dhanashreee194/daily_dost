import { Module } from '@nestjs/common';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { ScoringController } from './scoring.controller';
import { ScoringScheduler } from './scoring.scheduler';
import { ScoringService } from './scoring.service';

@Module({
  imports: [WhatsappModule],
  controllers: [ScoringController],
  providers: [ScoringService, ScoringScheduler],
  exports: [ScoringService],
})
export class ScoringModule {}
