-- Additive migration: Workspace & Project Team Communication
-- Preserves all existing tables and data.

CREATE TABLE IF NOT EXISTS taskms_chat_messages (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'org-global-era',
  unit_id TEXT NOT NULL,
  project_id TEXT,
  sender_id TEXT NOT NULL,
  body TEXT NOT NULL,
  attachment_url TEXT,
  attachment_name TEXT,
  reply_to_id TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_taskms_chat_unit_proj_time ON taskms_chat_messages(org_id, unit_id, project_id, created_at DESC);
