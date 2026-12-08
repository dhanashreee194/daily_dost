-- A12 · stage history, A14 · phone numbers in E.164.
-- Run as the admin role (DATABASE_ADMIN_URL), like 0001.

-- ---------- A12: lead_stage_history ----------
-- Read-only for clients: written by the server inside the same transaction as the stage change,
-- then pulled like any other synced entity. owner_id is denormalised from the lead so row
-- visibility (and the scope-delete on reassign) works without a join.
create table lead_stage_history (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  lead_id uuid not null,
  from_stage text,
  to_stage text not null,
  actor_id uuid references users(id),
  at timestamptz not null default now(),
  owner_id uuid not null references users(id),
  field_clocks jsonb not null default '{}',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lead_stage_history_lead on lead_stage_history (tenant_id, lead_id, at desc);
create index lead_stage_history_owner on lead_stage_history (tenant_id, owner_id) where deleted_at is null;

alter table lead_stage_history enable row level security;
alter table lead_stage_history force row level security;
create policy tenant_isolation on lead_stage_history
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Seed one row per existing lead so a client that has never synced sees where each lead started.
-- field_clocks are stamped with an HLC derived from the lead's creation time: clients merge rows by
-- per-field clock, and a row with no clocks loses every later comparison.
insert into lead_stage_history (id, tenant_id, lead_id, from_stage, to_stage, actor_id, at, owner_id, field_clocks)
select
  gen_random_uuid(), l.tenant_id, l.id, null, l.stage, null, l.created_at, l.owner_id,
  (select jsonb_object_agg(f, to_char(floor(extract(epoch from l.created_at) * 1000), 'FM0000000000000') || '-0000-migration')
     from unnest(array['leadId','fromStage','toStage','actorId','at','ownerId']) as f)
from leads l
where l.deleted_at is null;

-- Pull is driven by change_log, so backfilled rows need a log entry or no client ever sees them.
insert into change_log (tenant_id, entity, row_id, owner_before, owner_after, created_at)
select h.tenant_id, 'leadStageHistory', h.id, null, h.owner_id, h.at
from lead_stage_history h;

-- ---------- A14: E.164 ----------
-- Every tenant gets an explicit default region; the API uses it to parse numbers typed without
-- a country code. Existing rows are normalised by `npm run db:backfill:phones`, which needs
-- libphonenumber and therefore cannot run inside a .sql migration.
update tenants
set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{defaultRegion}', '"IN"', true)
where settings->>'defaultRegion' is null;

-- Exact-match index for WhatsApp inbound matching on the full number, replacing the
-- last-10-digits index that collided across countries.
create index leads_tenant_phone on leads (tenant_id, phone) where deleted_at is null;

grant select, insert, update, delete on all tables in schema public to crm_app;
grant usage, select on all sequences in schema public to crm_app;
