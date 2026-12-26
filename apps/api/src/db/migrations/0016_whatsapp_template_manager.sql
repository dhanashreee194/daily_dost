-- C14 · Template manager. Drafts are edited here, submitted to Meta, and their review status comes
-- back by webhook or the poll. `variables` maps each {{n}} to a lead field and Meta's example value.
alter table whatsapp_templates
  add column if not exists footer text,
  add column if not exists variables jsonb not null default '[]',
  add column if not exists meta_template_id text,
  add column if not exists rejected_reason text,
  add column if not exists submitted_at timestamptz,
  add column if not exists status_synced_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'whatsapp_templates_status_check') then
    alter table whatsapp_templates add constraint whatsapp_templates_status_check
      check (status in ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'DISABLED'));
  end if;
end $$;

create unique index if not exists whatsapp_templates_meta_id on whatsapp_templates (tenant_id, meta_template_id) where meta_template_id is not null;
