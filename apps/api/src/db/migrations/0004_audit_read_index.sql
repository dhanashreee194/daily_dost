create index audit_log_tenant_created_id
  on audit_log (tenant_id, created_at desc, id desc);
