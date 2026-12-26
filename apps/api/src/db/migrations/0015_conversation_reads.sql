-- C19 · Conversation model for the inbox. A conversation is a lead's WhatsApp thread: its
-- messages, newest first. Each user keeps their own read marker per conversation, so unread counts
-- are personal (a manager reading a rep's thread does not mark it read for the rep).
create table if not exists conversation_reads (
  tenant_id uuid not null references tenants(id),
  user_id uuid not null references users(id),
  lead_id uuid not null,
  last_read_at timestamptz not null,
  primary key (tenant_id, user_id, lead_id)
);

alter table conversation_reads enable row level security;
alter table conversation_reads force row level security;
do $$ begin
  if not exists (select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
                  where c.relname = 'conversation_reads' and p.polname = 'tenant_isolation') then
    create policy tenant_isolation on conversation_reads
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  end if;
end $$;

grant select, insert, update, delete on conversation_reads to crm_app;

-- The inbox reads each lead's newest message and counts inbound ones after a time.
create index if not exists messages_thread on messages (tenant_id, lead_id, created_at desc) where deleted_at is null and lead_id is not null;
