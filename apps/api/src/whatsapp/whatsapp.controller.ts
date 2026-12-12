import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Can, Ctx, Public, RequestCtx } from '../auth/decorators';
import { DbService } from '../db/db.service';
import { encrypt } from '../common/crypto';
import { WhatsappService } from './whatsapp.service';

@Controller()
export class WhatsappController {
  constructor(private wa: WhatsappService, private db: DbService) {}

  /** Meta webhook verification handshake. */
  @Public() @Get('webhooks/whatsapp')
  verify(@Query() q: Record<string, string>, @Res() res: Response) {
    const challenge = this.wa.verifyChallenge(q);
    if (challenge === null) throw new ForbiddenException();
    res.status(200).send(challenge);
  }

  /** Inbound messages + status callbacks. Signature is checked against the raw body. */
  @Public() @Post('webhooks/whatsapp') @HttpCode(200)
  async inbound(@Req() req: Request & { rawBody?: Buffer }, @Body() body: unknown) {
    if (!this.wa.verifySignature(req.rawBody, req.headers['x-hub-signature-256'] as string)) throw new ForbiddenException();
    // ack fast; processing errors are logged, Meta retries only on non-200
    const requestId = typeof req.id === 'string' ? req.id : randomUUID();
    this.wa.handleWebhook(body, requestId).catch((e) => this.wa.reportWebhookFailure(e, requestId));
    return { ok: true };
  }

  /** Store the tenant's WhatsApp credentials (called after Embedded Signup completes). */
  @Post('v1/whatsapp/connect') @Can('settings:manage')
  async connect(@Ctx() ctx: RequestCtx, @Body() body: unknown) {
    const b = z.object({ phoneNumberId: z.string().min(5), wabaId: z.string().optional(), accessToken: z.string().min(20) }).safeParse(body);
    if (!b.success) throw new BadRequestException(b.error.flatten());
    await this.db.query(
      `insert into whatsapp_accounts(tenant_id, phone_number_id, waba_id, token_enc) values($1,$2,$3,$4)
       on conflict (tenant_id) do update set phone_number_id = $2, waba_id = $3, token_enc = $4`,
      [ctx.tenantId, b.data.phoneNumberId, b.data.wabaId ?? null, encrypt(b.data.accessToken)]);
    return { connected: true };
  }
}
