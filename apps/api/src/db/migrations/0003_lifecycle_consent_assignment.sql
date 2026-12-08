-- S3 · A8 (visibility follows the lead), A9 (user lifecycle), C16 (consent), C18 (assignment).
-- Run as the admin role; the app still connects as crm_app and every new table carries RLS.

-- ---------- A9: user lifecycle ----------
alter table users add column if not exists deactivated_at timestamptz;
alter table users add column if not exists invited_at timestamptz;
alter table users add column if not exists last_login_at timestamptz;
-- Remote wipe: the device destroys its local copy on the next sync. A timestamp rather than a
-- flag, so a user who is reinstated later is not wiped again by a stale client.
alter table users add column if not exists wipe_requested_at timestamptz;

-- One table for both invites and password resets: same shape, same expiry rules, one place to
-- audit. The secret is never stored, only its SHA-256, exactly as refresh tokens are handled.
create table if not exists user_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  user_id uuid not null references users(id),
  kind text not null check (kind in ('invite','reset')),
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index if not exists user_tokens_open on user_tokens (tenant_id, user_id, kind) where used_at is null;
create unique index if not exists user_tokens_hash on user_tokens (token_hash);

-- ---------- C16: WhatsApp consent ----------
-- Keyed by phone number, not by lead: a contact who says STOP must stay opted out even if the
-- lead is merged, deleted and created again by a different rep tomorrow.
create table if not exists wa_consent (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  phone text not null,                                   -- E.164
  opted_in boolean not null,
  reason text not null,                                  -- stop_keyword | start_keyword | inbound | manual | import
  lead_id uuid,
  actor_id uuid references users(id),
  at timestamptz not null default now()
);
create index if not exists wa_consent_current on wa_consent (tenant_id, phone, at desc);

-- ---------- C18: round-robin rota ----------
create table if not exists assignment_state (
  tenant_id uuid primary key references tenants(id),
  last_user_id uuid references users(id),
  updated_at timestamptz not null default now()
);

-- ---------- RLS for the new tables ----------
do $$
declare t text;
begin
  foreach t in array array['user_tokens','wa_consent','assignment_state']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    if not exists (select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
                    where c.relname = t and p.polname = 'tenant_isolation') then
      execute format($p$create policy tenant_isolation on %I
        using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
        with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    end if;
  end loop;
end $$;

-- ---------- A8: notes and messages are visible through their lead ----------
-- Visibility used to come from author_id / owner_id, so a note a manager wrote on an exec's lead
-- was invisible to that exec, and a reassigned lead left its notes behind with the old owner.
-- The rule is now the parent lead's owner. Existing rows were logged under the old owner, so
-- every client needs one fresh change_log entry to re-evaluate them under the new rule.
insert into change_log (tenant_id, entity, row_id, owner_before, owner_after)
select n.tenant_id, 'notes', n.id, n.author_id, l.owner_id
from notes n join leads l on l.id = n.lead_id
where n.author_id is distinct from l.owner_id;

insert into change_log (tenant_id, entity, row_id, owner_before, owner_after)
select m.tenant_id, 'messages', m.id, m.owner_id, l.owner_id
from messages m join leads l on l.id = m.lead_id
where m.owner_id is distinct from l.owner_id;

-- ---------- A30: keyset pagination ----------
-- The list API pages on (updated_at, id); without this index page 400 of 50 000 leads is a sort.
create index if not exists leads_tenant_updated on leads (tenant_id, updated_at desc, id desc) where deleted_at is null;
create index if not exists tasks_tenant_updated on tasks (tenant_id, updated_at desc, id desc) where deleted_at is null;
create index if not exists notes_lead on notes (tenant_id, lead_id) where deleted_at is null;
create index if not exists messages_lead on messages (tenant_id, lead_id) where deleted_at is null;

grant select, insert, update, delete on all tables in schema public to crm_app;
grant usage, select on all sequences in schema public to crm_app;
