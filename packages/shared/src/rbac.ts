/**
 * Single source of truth for role-based access control.
 * Server enforces it (authoritative); clients use it only to hide/disable UI.
 * Permission string = `<resource>:<action>`; the value is the widest scope allowed.
 */
export const ROLES = ['owner', 'sales_manager', 'sales_exec', 'marketing_manager', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export type Scope = 'own' | 'team' | 'all';
export type Resource =
  | 'lead' | 'task' | 'note' | 'message' | 'campaign' | 'ai'
  | 'report' | 'user' | 'settings' | 'audit' | 'export';
export type Action =
  | 'read' | 'create' | 'update' | 'delete' | 'reassign'
  | 'send' | 'approve' | 'use' | 'manage';
export type Permission = `${Resource}:${Action}`;

type Matrix = Record<Role, Partial<Record<Permission, Scope>>>;

export const PERMISSIONS: Matrix = {
  owner: {
    'lead:read': 'all', 'lead:create': 'all', 'lead:update': 'all', 'lead:delete': 'all', 'lead:reassign': 'all',
    'task:read': 'all', 'task:create': 'all', 'task:update': 'all', 'task:delete': 'all',
    'note:read': 'all', 'note:create': 'all', 'note:update': 'all',
    'message:read': 'all', 'message:send': 'all',
    'campaign:read': 'all', 'campaign:create': 'all', 'campaign:send': 'all', 'campaign:approve': 'all',
    'ai:use': 'all', 'report:read': 'all', 'export:read': 'all',
    'user:manage': 'all', 'settings:manage': 'all', 'audit:read': 'all',
  },
  sales_manager: {
    'lead:read': 'team', 'lead:create': 'team', 'lead:update': 'team', 'lead:reassign': 'team',
    'task:read': 'team', 'task:create': 'team', 'task:update': 'team', 'task:delete': 'team',
    'note:read': 'team', 'note:create': 'team', 'note:update': 'team',
    'message:read': 'team', 'message:send': 'team',
    'campaign:read': 'all', 'campaign:approve': 'all',
    'ai:use': 'team', 'report:read': 'team', 'export:read': 'team',
  },
  sales_exec: {
    'lead:read': 'own', 'lead:create': 'own', 'lead:update': 'own',
    'task:read': 'own', 'task:create': 'own', 'task:update': 'own', 'task:delete': 'own',
    'note:read': 'own', 'note:create': 'own', 'note:update': 'own',
    'message:read': 'own', 'message:send': 'own',
    'ai:use': 'own', 'report:read': 'own',
  },
  marketing_manager: {
    'lead:read': 'all',
    'task:read': 'own', 'task:create': 'own', 'task:update': 'own',
    'note:read': 'own', 'note:create': 'own',
    'campaign:read': 'all', 'campaign:create': 'all', 'campaign:send': 'all',
    'ai:use': 'all', 'report:read': 'all', 'export:read': 'own',
  },
  viewer: {
    'lead:read': 'all', 'report:read': 'all',
  },
};

export interface Actor {
  id: string;
  role: Role;
  /** ids of the actor's reports (and the actor) for `team` scope */
  teamIds: string[];
}

export function scopeFor(role: Role, perm: Permission): Scope | null {
  return PERMISSIONS[role][perm] ?? null;
}

export function can(role: Role, perm: Permission): boolean {
  return scopeFor(role, perm) !== null;
}

/** Is the actor allowed `perm` on a row owned by `ownerId`? */
export function canOnRow(actor: Actor, perm: Permission, ownerId: string | null | undefined): boolean {
  const scope = scopeFor(actor.role, perm);
  if (!scope) return false;
  if (scope === 'all') return true;
  if (!ownerId) return false;
  if (scope === 'own') return ownerId === actor.id;
  return actor.teamIds.includes(ownerId);
}

/** Owner ids the actor may see for `perm`; `'all'` means no owner filter. */
export function visibleOwnerIds(actor: Actor, perm: Permission): string[] | 'all' | null {
  const scope = scopeFor(actor.role, perm);
  if (!scope) return null;
  if (scope === 'all') return 'all';
  return scope === 'own' ? [actor.id] : actor.teamIds;
}
