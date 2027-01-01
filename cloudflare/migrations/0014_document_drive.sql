-- 0014: Folder & File Management System (Document Drive) - additive only

CREATE TABLE IF NOT EXISTS taskms_drive_folders (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2563eb',
  visibility TEXT NOT NULL DEFAULT 'team_view',
  is_starred INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_taskms_df_org_parent ON taskms_drive_folders(org_id, parent_id);

CREATE TABLE IF NOT EXISTS taskms_drive_files (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  folder_id TEXT,
  name TEXT NOT NULL,
  file_url TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  is_starred INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  uploaded_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_taskms_dfile_org_folder ON taskms_drive_files(org_id, folder_id);
