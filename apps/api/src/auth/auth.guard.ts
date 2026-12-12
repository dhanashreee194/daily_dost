import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { can, type Permission, type Role } from '@simplecrm/shared';
import { verify } from 'jsonwebtoken';
import { DbService } from '../db/db.service';
import { IS_PUBLIC, PERMISSION, type RequestCtx } from './decorators';
import { TeamsService } from './teams.service';

/** Global guard: JWT -> live user lookup (so deactivation is immediate) -> RBAC check. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private db: DbService, private teams: TeamsService) {}

  async canActivate(ec: ExecutionContext): Promise<boolean> {
    const targets = [ec.getHandler(), ec.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ec.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      id?: unknown;
      ctx?: RequestCtx;
    }>();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException();
    let claims: { sub: string; tid: string };
    try {
      claims = verify(token, process.env.JWT_ACCESS_SECRET!) as typeof claims;
    } catch {
      throw new UnauthorizedException('invalid or expired token');
    }

    const actor = await this.db.tx(claims.tid, async (c) => {
      // Read live so a deactivated user is locked out on the next request, not the next deploy.
      const u = await c.query(`select id, role, status from users where id = $1`, [claims.sub]);
      if (!u.rowCount || u.rows[0].status !== 'active') return null;
      // A7: the hierarchy walk is cached; see TeamsService for why and for how long.
      const teamIds = await this.teams.teamIds(c, claims.tid, claims.sub);
      return { id: u.rows[0].id as string, role: u.rows[0].role as Role, teamIds };
    });
    if (!actor) throw new UnauthorizedException('user disabled');

    const perm = this.reflector.getAllAndOverride<Permission | undefined>(PERMISSION, targets);
    if (perm && !can(actor.role, perm)) throw new ForbiddenException(`missing permission ${perm}`);

    req.ctx = {
      tenantId: claims.tid,
      actor,
      requestId: typeof req.id === 'string' ? req.id : randomUUID(),
    };
    return true;
  }
}
