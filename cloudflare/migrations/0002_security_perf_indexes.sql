-- Additive migration: Rate-limiting table + performance composite indexes
-- Preserves all existing tables and data.

CREATE TABLE IF NOT EXISTS taskms_auth_attempts (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  window_start INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_taskms_tasks_unit_status_due ON taskms_tasks(unit_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_taskms_tasks_project ON taskms_tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_taskms_projects_unit ON taskms_projects(unit_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_notices_unit_active ON taskms_notices(unit_id, is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_followups_task_due ON taskms_task_followups(task_id, completed_at, followup_at);
CREATE INDEX IF NOT EXISTS idx_taskms_checklist_task ON taskms_task_checklist(task_id);
CREATE INDEX IF NOT EXISTS idx_taskms_evidence_task ON taskms_task_evidence(task_id);
CREATE INDEX IF NOT EXISTS idx_taskms_work_plans_unit_start ON taskms_work_plans(unit_id, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_work_plan_items_plan_date ON taskms_work_plan_items(plan_id, planned_date);
CREATE INDEX IF NOT EXISTS idx_taskms_elapsed_clocks_task_open ON taskms_task_elapsed_clocks(task_id, stopped_at);
CREATE INDEX IF NOT EXISTS idx_taskms_audit_created ON taskms_audit_logs(created_at DESC);
