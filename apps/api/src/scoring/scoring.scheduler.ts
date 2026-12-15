import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { loadEnv } from '../common/env';
import { errorType, sanitizeLogFields } from '../common/log-sanitizer';
import { RedisConnectionProvider } from '../whatsapp/redis-connection';
import { ScoringService } from './scoring.service';

export const SCORING_QUEUE_NAME = 'lead-scores';
/** 02:30 India time, when nobody is selling. Every API instance upserts the same scheduler, so it runs once. */
export const NIGHTLY = { id: 'lead-scores-nightly', pattern: '30 2 * * *', tz: 'Asia/Kolkata' } as const;

/**
 * C22 · Nightly rescoring on the A24 queue. BullMQ keeps one schedule however many API instances
 * start, and a single worker job rescores tenant by tenant. Set SCORING_NIGHTLY=off to skip it.
 */
@Injectable()
export class ScoringScheduler implements OnModuleInit, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly redis: RedisConnectionProvider,
    private readonly scoring: ScoringService,
    @Inject(PinoLogger) private readonly log: PinoLogger,
  ) {}

  async onModuleInit() {
    if (loadEnv().SCORING_NIGHTLY === 'off') return;
    this.queue = new Queue(SCORING_QUEUE_NAME, { connection: this.redis.createConnection() });
    await this.queue.upsertJobScheduler(NIGHTLY.id, { pattern: NIGHTLY.pattern, tz: NIGHTLY.tz }, {
      name: 'rescore-all', opts: { removeOnComplete: 30, removeOnFail: 30 },
    });
    this.worker = new Worker(SCORING_QUEUE_NAME, () => this.run(), {
      connection: this.redis.createConnection(), concurrency: 1,
    });
    this.worker.on('error', (e) => this.log.error(sanitizeLogFields({ event: 'scoring.worker.error', errorType: errorType(e) })));
  }

  async run() {
    const started = Date.now();
    const out = await this.scoring.scoreAllTenants((tenantId, e) =>
      this.log.error(sanitizeLogFields({ event: 'scoring.tenant_failed', tenantId, errorType: errorType(e) })));
    this.log.info(sanitizeLogFields({ event: 'scoring.nightly_done', ...out, ms: Date.now() - started }));
    return out;
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
