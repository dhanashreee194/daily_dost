import { Module } from '@nestjs/common';
import { SyncModule } from '../sync/sync.module';
import { RecordsController } from './records.controller';

@Module({ imports: [SyncModule], controllers: [RecordsController] })
export class RecordsModule {}
