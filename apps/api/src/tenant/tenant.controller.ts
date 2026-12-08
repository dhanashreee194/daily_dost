import { Body, Controller, Get, Patch } from '@nestjs/common';
import { Can, Ctx, type RequestCtx } from '../auth/decorators';
import { TenantSettingsService } from './tenant-settings.service';

/** A16 · Everything a client needs to render a workspace it has never seen before. */
@Controller('v1/tenant/settings')
export class TenantController {
  constructor(private settings: TenantSettingsService) {}

  /** Any signed-in user: the clients need stages and currency to render anything at all. */
  @Get()
  get(@Ctx() ctx: RequestCtx) { return this.settings.get(ctx.tenantId); }

  @Patch() @Can('settings:manage')
  update(@Ctx() ctx: RequestCtx, @Body() body: unknown) {
    return this.settings.update(ctx.tenantId, ctx.actor.id, body);
  }
}
