-- C22 · Server-enhanced lead scores, written by the nightly batch and on demand.
-- `baseline` is what the device computes offline from the same lead; `score` adds a bounded
-- server adjustment (SERVER_SCORE_MARGIN in @simplecrm/shared), so the two never drift apart.
create table if not exists lead_scores (
  tenant_id uuid not null references tenants(id),
  lead_id uuid not null,
  score int not null check (score between 0 and 100),
  baseline int not null check (baseline between 0 and 100),
  reasons jsonb not null default '[]',
  computed_at timestamptz not null default now(),
  primary key (tenant_id, lead_id)
);

alter table lead_scores enable row level security;
alter table lead_scores force row level security;
do $$ begin
  if not exists (select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
                  where c.relname = 'lead_scores' and p.polname = 'tenant_isolation') then
    create policy tenant_isolation on lead_scores
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  end if;
end $$;

grant select, insert, update, delete on lead_scores to crm_app;
