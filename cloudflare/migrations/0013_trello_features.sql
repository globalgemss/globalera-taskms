-- 0013: Trello-inspired features (Archive, Cover, Custom Labels, Watchers, Templates) - additive only

ALTER TABLE taskms_tasks ADD COLUMN archived_at TEXT;
ALTER TABLE taskms_tasks ADD COLUMN cover_value TEXT;
ALTER TABLE taskms_tasks ADD COLUMN labels_json TEXT;

CREATE TABLE IF NOT EXISTS taskms_task_labels (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2563eb',
  created_at TEXT NOT NULL,
  UNIQUE (org_id, name)
);
CREATE INDEX IF NOT EXISTS idx_taskms_labels_org ON taskms_task_labels(org_id);

CREATE TABLE IF NOT EXISTS taskms_task_watchers (
  task_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_taskms_watchers_user ON taskms_task_watchers(user_id);

CREATE TABLE IF NOT EXISTS taskms_task_templates (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  unit_id TEXT,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'Normal',
  estimated_minutes INTEGER NOT NULL DEFAULT 60,
  checklist_json TEXT,
  cover_value TEXT,
  labels_json TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_taskms_tpl_org ON taskms_task_templates(org_id);
