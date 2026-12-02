import { Body, Controller, Get, HttpException, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Ctx, RequestCtx } from '../auth/decorators';
import { SyncService, UpgradeRequired } from './sync.service';

const pushSchema = z.object({
  protocol: z.number(),
  deviceId: z.string().min(1).max(100),
  mutations: z.array(z.object({
    id: z.string().min(1).max(100),
    entity: z.string(),
    rowId: z.string().uuid(),
    op: z.enum(['upsert', 'delete']),
    patch: z.record(z.unknown()).optional(),
    hlc: z.string().regex(/^\d{13}-\d{4}-.+$/),
  })).max(200),
});

@Controller('v1/sync')
export class SyncController {
  constructor(private sync: SyncService) {}

  @Post('push')
  async push(@Ctx() ctx: RequestCtx, @Body() body: unknown) {
    const req = pushSchema.parse(body);
    try { return await this.sync.push(ctx.tenantId, ctx.actor, req); }
    catch (e) { if (e instanceof UpgradeRequired) throw new HttpException('client upgrade required', 426); throw e; }
  }

  @Get('pull')
  pull(@Ctx() ctx: RequestCtx, @Query('cursor') cursor = '0', @Query('limit') limit = '500') {
    return this.sync.pull(ctx.tenantId, ctx.actor, Number(cursor) || 0, Number(limit) || 500);
  }
}
