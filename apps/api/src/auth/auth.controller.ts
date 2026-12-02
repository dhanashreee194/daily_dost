import { Body, Controller, Get, Post } from '@nestjs/common';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { Ctx, Public, RequestCtx } from './decorators';

const loginSchema = z.object({ tenant: z.string().min(1), email: z.string().email(), password: z.string().min(1), deviceId: z.string().optional() });
const refreshSchema = z.object({ refreshToken: z.string().min(10), deviceId: z.string().optional() });

@Controller('v1/auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public() @Post('login')
  login(@Body() body: unknown) {
    const b = loginSchema.parse(body);
    return this.auth.login(b.tenant, b.email, b.password, b.deviceId);
  }

  @Public() @Post('refresh')
  refresh(@Body() body: unknown) {
    const b = refreshSchema.parse(body);
    return this.auth.refresh(b.refreshToken, b.deviceId);
  }

  @Post('logout')
  async logout(@Ctx() ctx: RequestCtx) {
    await this.auth.logout(ctx.tenantId, ctx.actor.id);
    return { ok: true };
  }

  @Get('me')
  me(@Ctx() ctx: RequestCtx) {
    return { id: ctx.actor.id, role: ctx.actor.role, tenantId: ctx.tenantId };
  }
}
