import { Module } from '@nestjs/common';
import { SyncModule } from '../sync/sync.module';
import { MarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';

@Module({ imports: [SyncModule], controllers: [MarketingController], providers: [MarketingService] })
export class MarketingModule {}
