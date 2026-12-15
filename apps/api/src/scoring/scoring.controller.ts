import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Can, Ctx, type RequestCtx } from '../auth/decorators';
import { ScoringService } from './scoring.service';

@Controller('v1/leads')
export class ScoringController {
  constructor(private scoring: ScoringService) {}

  /** C22 · Server-enhanced score with its reasons, and the offline baseline it was built on. */
  @Get(':id/score') @Can('lead:read')
  score(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.scoring.forLead(ctx.tenantId, ctx.actor, id);
  }

  /** Rescore the whole workspace now instead of waiting for tonight's run. */
  @Post('scores/recompute') @Can('settings:manage')
  async recompute(@Ctx() ctx: RequestCtx) {
    return { scored: await this.scoring.scoreTenant(ctx.tenantId) };
  }
}
