import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { TEMPLATE_STATUSES, type TemplateStatus } from '@simplecrm/shared';
import { Can, Ctx, type RequestCtx } from '../auth/decorators';
import { TemplatesService } from './templates.service';

@Controller('v1/whatsapp/templates')
export class TemplatesController {
  constructor(private templates: TemplatesService) {}

  /** C14 · Every template with its review status; marketing and managers. */
  @Get() @Can('campaign:read')
  list(@Ctx() ctx: RequestCtx, @Query('status') status?: string) {
    if (status !== undefined && !(TEMPLATE_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException({ error: 'validation_failed', message: `status must be one of ${TEMPLATE_STATUSES.join(', ')}` });
    }
    return this.templates.list(ctx.tenantId, status as TemplateStatus | undefined);
  }

  /** Approved templates only, for the send picker; anyone who can send messages. */
  @Get('approved') @Can('message:send')
  approved(@Ctx() ctx: RequestCtx) {
    return this.templates.list(ctx.tenantId, 'APPROVED');
  }

  @Post() @Can('campaign:create')
  create(@Ctx() ctx: RequestCtx, @Body() body: unknown) {
    return this.templates.create(ctx.tenantId, body);
  }

  /** Pull review status from Meta now instead of waiting for the poll. */
  @Post('sync') @HttpCode(200) @Can('campaign:create')
  async sync(@Ctx() ctx: RequestCtx) {
    return { changed: await this.templates.syncStatus(ctx.tenantId) };
  }

  @Patch(':id') @Can('campaign:create')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.templates.update(ctx.tenantId, id, body);
  }

  @Post(':id/submit') @HttpCode(200) @Can('campaign:create')
  submit(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.templates.submit(ctx.tenantId, id);
  }

  @Delete(':id') @HttpCode(204) @Can('campaign:create')
  async remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    await this.templates.remove(ctx.tenantId, id);
  }
}
