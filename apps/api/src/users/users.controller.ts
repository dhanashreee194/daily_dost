import { Body, Controller, Get, Post } from '@nestjs/common';
import { z } from 'zod';
import { ROLES } from '@simplecrm/shared';
import { AuthService } from '../auth/auth.service';
import { Can, Ctx, RequestCtx } from '../auth/decorators';
import { DbService } from '../db/db.service';
import { TeamsService } from '../auth/teams.service';

const createSchema = z.object({
  email: z.string().email(), name: z.string().min(1), role: z.enum(ROLES),
  password: z.string().min(10), managerId: z.string().uuid().nullable().optional(),
});

/** Minimal admin user management (M6 expands: invites, reset, deactivate, teams). */
@Controller('v1/admin/users')
export class UsersController {
  constructor(private db: DbService, private auth: AuthService, private teams: TeamsService) {}

  @Get() @Can('user:manage')
  list(@Ctx() ctx: RequestCtx) {
    return this.db.tx(ctx.tenantId, async (c) =>
      (await c.query(`select id,email,name,role,manager_id as "managerId",status from users order by name`)).rows);
  }

  @Post() @Can('user:manage')
  create(@Ctx() ctx: RequestCtx, @Body() body: unknown) {
    const b = createSchema.parse(body);
    return this.db.tx(ctx.tenantId, async (c) => {
      const r = await c.query(
        `insert into users(tenant_id,email,name,role,password_hash,manager_id) values($1,$2,$3,$4,$5,$6)
         returning id,email,name,role`,
        [ctx.tenantId, b.email, b.name, b.role, await this.auth.hashPassword(b.password), b.managerId ?? null]);
      await c.query(`insert into audit_log(tenant_id,user_id,action,target) values($1,$2,'user.create',$3)`,
        [ctx.tenantId, ctx.actor.id, r.rows[0].id]);
      // A7: a new report changes who every manager above them can see.
      this.teams.invalidate(ctx.tenantId);
      return r.rows[0];
    });
  }
}
