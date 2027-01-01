-- 0015: Personal Notes, Sticky Notes & Voice Notes (additive only)

CREATE TABLE IF NOT EXISTS taskms_personal_notes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'note',
  title TEXT NOT NULL,
  body TEXT,
  tag TEXT,
  color TEXT DEFAULT '#fef9c3',
  audio_url TEXT,
  audio_seconds INTEGER NOT NULL DEFAULT 0,
  transcript TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_taskms_pnotes_owner ON taskms_personal_notes(org_id, user_id, kind);
