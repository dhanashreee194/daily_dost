import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { ROLES } from '@simplecrm/shared';
import { AuthService } from '../auth/auth.service';
import { Can, Ctx, RequestCtx } from '../auth/decorators';
import { DbService } from '../db/db.service';
import { TeamsService } from '../auth/teams.service';
import { writeAudit } from '../common/audit';

const roleSchema = z.object({ role: z.enum(ROLES) });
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
      await writeAudit(c, ctx.tenantId, ctx.actor.id, 'user.create', r.rows[0].id, { role: b.role });
      // A7: a new report changes who every manager above them can see.
      this.teams.invalidate(ctx.tenantId);
      return r.rows[0];
    });
  }

  /**
   * A6 + A11 · Change someone's role.
   *
   * Two things have to happen besides the update. The change is audited, because a permission
   * change is the event an audit log exists for. And the user's devices are told to start over:
   * masking (A11) and scope are applied as rows leave the server, so whatever they pulled under
   * the old role is still sitting in their local database — a demoted rep would keep every lead's
   * phone number offline, and a promoted one would keep seeing `[phone]` until each lead changed.
   * The wipe flag is the mechanism A9 already built; pull hands it over and clears it, and the
   * device re-syncs from scratch under the new role.
   */
  @Patch(':id/role') @Can('user:manage')
  setRole(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { role } = roleSchema.parse(body);
    return this.db.tx(ctx.tenantId, async (c) => {
      const before = (await c.query(`select id, role from users where id = $1 for update`, [id])).rows[0];
      if (!before) throw new NotFoundException();
      if (before.role === role) return { id, role, changed: false };

      await c.query(`update users set role = $1 where id = $2`, [role, id]);
      await writeAudit(c, ctx.tenantId, ctx.actor.id, 'user.role_change', id, { from: before.role, to: role });
      await c.query(`update users set wipe_requested_at = now() where id = $1`, [id]);
      // A7: the hierarchy the cache holds was built from the old roles.
      this.teams.invalidate(ctx.tenantId);
      return { id, role, changed: true };
    });
  }
}
