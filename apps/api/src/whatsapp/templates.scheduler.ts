import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { errorType, sanitizeLogFields } from '../common/log-sanitizer';
import { RedisConnectionProvider } from './redis-connection';
import { TemplatesService } from './templates.service';

/** C14 · "Status changes from Meta land within one poll cycle": the cycle is 15 minutes. */
export const TEMPLATE_POLL = { queue: 'whatsapp-template-status', id: 'template-status-poll', every: 15 * 60_000 } as const;

@Injectable()
export class TemplateStatusScheduler implements OnModuleInit, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  constructor(
    private readonly redis: RedisConnectionProvider,
    private readonly templates: TemplatesService,
    @Inject(PinoLogger) private readonly log: PinoLogger,
  ) {}

  async onModuleInit() {
    this.queue = new Queue(TEMPLATE_POLL.queue, { connection: this.redis.createConnection() });
    await this.queue.upsertJobScheduler(TEMPLATE_POLL.id, { every: TEMPLATE_POLL.every }, {
      name: 'poll', opts: { removeOnComplete: 20, removeOnFail: 20 },
    });
    this.worker = new Worker(TEMPLATE_POLL.queue, async () => {
      const tenants = await this.templates.syncAll((tenantId, e) =>
        this.log.warn(sanitizeLogFields({ event: 'whatsapp.templates.sync_failed', tenantId, errorType: errorType(e) })));
      return { tenants };
    }, { connection: this.redis.createConnection(), concurrency: 1 });
    this.worker.on('error', (e) => this.log.error(sanitizeLogFields({ event: 'whatsapp.templates.worker_error', errorType: errorType(e) })));
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
