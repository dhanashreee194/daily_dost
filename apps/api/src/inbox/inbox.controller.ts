import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Can, Ctx, type RequestCtx } from '../auth/decorators';
import { INBOX_PAGE_MAX, InboxService } from './inbox.service';

export const inboxQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(INBOX_PAGE_MAX).optional(),
  filter: z.enum(['all', 'unread']).optional(),
});
const readSchema = z.object({ upTo: z.string().datetime({ offset: true }).optional() }).strict();

@Controller('v1/inbox')
export class InboxController {
  constructor(private inbox: InboxService) {}

  /** C19 · Conversations the caller may see, newest first, with unread counts and the 24 h window. */
  @Get() @Can('message:read')
  list(@Ctx() ctx: RequestCtx, @Query() query: unknown) {
    const q = inboxQuerySchema.safeParse(query);
    if (!q.success) throw new BadRequestException({ error: 'validation_failed', details: q.error.flatten() });
    return this.inbox.list(ctx.tenantId, ctx.actor, { cursor: q.data.cursor, limit: q.data.limit, unreadOnly: q.data.filter === 'unread' });
  }

  @Get('unread') @Can('message:read')
  unread(@Ctx() ctx: RequestCtx) {
    return this.inbox.unread(ctx.tenantId, ctx.actor);
  }

  @Post(':leadId/read') @HttpCode(200) @Can('message:read')
  read(@Ctx() ctx: RequestCtx, @Param('leadId', ParseUUIDPipe) leadId: string, @Body() body: unknown) {
    const b = readSchema.safeParse(body ?? {});
    if (!b.success) throw new BadRequestException({ error: 'validation_failed', details: b.error.flatten() });
    return this.inbox.markRead(ctx.tenantId, ctx.actor, leadId, b.data.upTo);
  }
}
