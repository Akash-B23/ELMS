-- Phase 8: Performance Composite Indexes & Immutable Ledger/Audit Update Protection

-- 1. Performance composite indexes for high-frequency tenant-scoped queries
CREATE INDEX IF NOT EXISTS "employee_profiles_organization_id_deleted_at_employment_sta_idx"
  ON "employee_profiles" ("organization_id", "deleted_at", "employment_status");

CREATE INDEX IF NOT EXISTS "leave_balance_accounts_organization_id_leave_year_leave_typ_idx"
  ON "leave_balance_accounts" ("organization_id", "leave_year", "leave_type_id");

CREATE INDEX IF NOT EXISTS "leave_applications_organization_id_status_start_date_end_da_idx"
  ON "leave_applications" ("organization_id", "status", "start_date", "end_date");

-- 2. Database-level immutability guards: forbid UPDATE on append-only audit_logs and leave_balance_transactions
-- audit_logs allows only FK ON DELETE SET NULL on actor_id when no other audit fields are altered.
CREATE OR REPLACE FUNCTION elms_prevent_audit_log_update()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.actor_id IS NOT NULL
     AND NEW.actor_id IS NULL
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
     AND NEW.action IS NOT DISTINCT FROM OLD.action
     AND NEW.entity_type IS NOT DISTINCT FROM OLD.entity_type
     AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
     AND NEW.old_values_json IS NOT DISTINCT FROM OLD.old_values_json
     AND NEW.new_values_json IS NOT DISTINCT FROM OLD.new_values_json
     AND NEW.reason IS NOT DISTINCT FROM OLD.reason
     AND NEW.ip_address IS NOT DISTINCT FROM OLD.ip_address
     AND NEW.user_agent IS NOT DISTINCT FROM OLD.user_agent
     AND NEW.request_id IS NOT DISTINCT FROM OLD.request_id
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Table "audit_logs" is append-only and historical rows cannot be updated'
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION elms_prevent_ledger_update()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table "leave_balance_transactions" is append-only and historical rows cannot be updated'
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_prevent_update ON "audit_logs";
CREATE TRIGGER trg_audit_logs_prevent_update
  BEFORE UPDATE ON "audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION elms_prevent_audit_log_update();

DROP TRIGGER IF EXISTS trg_leave_balance_transactions_prevent_update ON "leave_balance_transactions";
CREATE TRIGGER trg_leave_balance_transactions_prevent_update
  BEFORE UPDATE ON "leave_balance_transactions"
  FOR EACH ROW
  EXECUTE FUNCTION elms_prevent_ledger_update();
