import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Actor, Permission } from '@simplecrm/shared';

export interface RequestCtx {
  tenantId: string;
  actor: Actor;
  requestId: string;
}

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const PERMISSION = 'permission';
/** Route requires this permission at *some* scope; row-level scope is enforced in services. */
export const Can = (p: Permission) => SetMetadata(PERMISSION, p);

export const Ctx = createParamDecorator((_d: unknown, ec: ExecutionContext): RequestCtx => ec.switchToHttp().getRequest().ctx);
