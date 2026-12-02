-- SimpleCRM initial schema. Multi-tenant with Row Level Security.
-- Run as the admin role (DATABASE_ADMIN_URL); the app connects as crm_app (no BYPASSRLS).

create extension if not exists pgcrypto;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'crm_app') then
    create role crm_app login password 'crm_app';
  end if;
end $$;

-- tenants is not tenant-scoped (needed to resolve a slug at login)
create table tenants (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  settings jsonb not null default '{"aiEnabled": false, "aiMonthlyQuota": 500, "offlineSessionDays": 14}',
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  email text not null,
  name text not null,
  role text not null check (role in ('owner','sales_manager','sales_exec','marketing_manager','viewer')),
  password_hash text not null,
  manager_id uuid references users(id),
  status text not null default 'active' check (status in ('active','disabled')),
  created_at timestamptz not null default now(),
  unique (tenant_id, email)
);

create table refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  user_id uuid not null references users(id),
  family_id uuid not null,
  token_hash text not null,
  device_id text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- synced entities: every row has field_clocks (per-field HLC) + tombstone ----------
create table leads (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  name text not null default '',
  company text, phone text, email text, interest text, source text,
  stage text not null default 'New',
  temp text not null default 'Warm',
  value_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  next_action text, next_action_at timestamptz,
  note text, lost_reason text,
  tags jsonb not null default '[]',
  wa_opt_in boolean not null default false,
  last_inbound_at timestamptz,                       -- WhatsApp 24h window (server-set)
  owner_id uuid not null references users(id),
  field_clocks jsonb not null default '{}',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index leads_tenant_owner on leads (tenant_id, owner_id) where deleted_at is null;
create index leads_phone_digits on leads (tenant_id, (regexp_replace(coalesce(phone,''), '\D', '', 'g')));

create table tasks (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  title text not null default '',
  due_at timestamptz,
  priority text not null default 'normal',
  status text not null default 'open',
  assignee_id uuid not null references users(id),
  lead_id uuid,
  field_clocks jsonb not null default '{}',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_tenant_assignee on tasks (tenant_id, assignee_id, due_at) where deleted_at is null;

create table notes (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  lead_id uuid,
  body text not null default '',
  kind text not null default 'note',
  author_id uuid not null references users(id),
  field_clocks jsonb not null default '{}',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table messages (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  lead_id uuid,
  direction text not null default 'out' check (direction in ('in','out')),
  status text not null default 'queued',            -- queued|sent|delivered|read|failed|received
  body text not null default '',
  template_name text, template_vars jsonb,
  wa_message_id text,
  error text,
  owner_id uuid not null references users(id),
  field_clocks jsonb not null default '{}',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index messages_wa_id on messages (tenant_id, wa_message_id) where wa_message_id is not null;

-- ---------- sync plumbing ----------
create table change_log (
  seq bigserial primary key,
  tenant_id uuid not null references tenants(id),
  entity text not null,
  row_id uuid not null,
  owner_before uuid,
  owner_after uuid,
  created_at timestamptz not null default now()
);
create index change_log_tenant_seq on change_log (tenant_id, seq);

create table applied_mutations (
  id text primary key,
  tenant_id uuid not null references tenants(id),
  created_at timestamptz not null default now()
);

-- ---------- WhatsApp, marketing, AI, audit ----------
-- not under RLS: looked up by phone_number_id from Meta webhooks before the tenant is known.
create table whatsapp_accounts (
  tenant_id uuid primary key references tenants(id),
  phone_number_id text unique not null,
  waba_id text,
  token_enc text not null,                          -- AES-256-GCM, see common/crypto.ts
  created_at timestamptz not null default now()
);

create table whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null, language text not null default 'en', category text not null default 'MARKETING',
  body text not null, status text not null default 'DRAFT',
  created_at timestamptz not null default now(),
  unique (tenant_id, name, language)
);

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null, segment jsonb not null, template_name text,
  status text not null default 'draft', scheduled_at timestamptz,
  created_by uuid references users(id), approved_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table ai_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  user_id uuid references users(id),
  feature text not null, model text, status text not null,
  tokens_in int, tokens_out int,
  created_at timestamptz not null default now()
);
create index ai_runs_tenant_month on ai_runs (tenant_id, created_at);

create table audit_log (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id),
  user_id uuid, action text not null, target text, meta jsonb,
  created_at timestamptz not null default now()
);

-- ---------- Row Level Security ----------
do $$
declare t text;
begin
  foreach t in array array['users','refresh_tokens','leads','tasks','notes','messages','change_log',
                           'applied_mutations','whatsapp_templates','campaigns','ai_runs','audit_log']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  end loop;
end $$;

grant usage on schema public to crm_app;
grant select, insert, update, delete on all tables in schema public to crm_app;
grant usage, select on all sequences in schema public to crm_app;
