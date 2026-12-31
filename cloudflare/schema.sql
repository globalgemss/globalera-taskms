-- Global Era TaskMS — Cloudflare D1 SQLite Schema (isolated `taskms_*` prefix in shared D1)

CREATE TABLE IF NOT EXISTS taskms_counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO taskms_counters (name, value) VALUES ('user_code', 1), ('project_no', 0), ('task_no', 0);

CREATE TABLE IF NOT EXISTS taskms_business_units (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#2463eb',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_departments (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_profiles (
  id TEXT PRIMARY KEY,
  user_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  password_salt TEXT,
  phone TEXT,
  alternate_phone TEXT,
  address TEXT,
  joining_date TEXT,
  designation TEXT,
  department_id TEXT REFERENCES taskms_departments(id),
  manager_id TEXT REFERENCES taskms_profiles(id),
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'manager', 'staff')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Suspended')),
  token_valid_after INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_unit_memberships (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('unit_admin', 'manager', 'staff', 'viewer')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(unit_id, user_id)
);

CREATE TABLE IF NOT EXISTS taskms_user_access_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES taskms_profiles(id),
  nonce TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_user_timeline (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  actor_id TEXT REFERENCES taskms_profiles(id),
  entry_type TEXT NOT NULL,
  description TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'User' CHECK (visibility IN ('User', 'Admin')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_projects (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  project_no TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On Hold', 'Completed', 'Archived')),
  manager_id TEXT REFERENCES taskms_profiles(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_project_milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES taskms_projects(id),
  title TEXT NOT NULL,
  due_date TEXT,
  is_done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_tasks (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  task_no TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  project_id TEXT REFERENCES taskms_projects(id),
  priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'Assigned' CHECK (status IN ('New', 'Assigned', 'In Progress', 'Waiting', 'On Hold', 'Review', 'Completed', 'Cancelled')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  start_date TEXT,
  due_date TEXT,
  due_time TEXT,
  estimated_minutes INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES taskms_profiles(id),
  supervisor_id TEXT REFERENCES taskms_profiles(id),
  completed_by TEXT REFERENCES taskms_profiles(id),
  completed_at TEXT,
  client_request_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_assignees (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  assigned_by TEXT REFERENCES taskms_profiles(id),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(task_id, user_id)
);

CREATE TABLE IF NOT EXISTS taskms_task_timeline (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  actor_id TEXT REFERENCES taskms_profiles(id),
  entry_type TEXT NOT NULL,
  description TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'Team' CHECK (visibility IN ('Team', 'Manager', 'Admin')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_notes (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  author_id TEXT REFERENCES taskms_profiles(id),
  body TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'Team' CHECK (visibility IN ('Team', 'Manager', 'Admin')),
  note_type TEXT NOT NULL DEFAULT 'General',
  attachment_url TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  edited_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_note_edits (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES taskms_task_notes(id),
  editor_id TEXT REFERENCES taskms_profiles(id),
  old_body TEXT NOT NULL,
  new_body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_followups (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  created_by TEXT REFERENCES taskms_profiles(id),
  followup_at TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'Call',
  outcome TEXT,
  remarks TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_reviews (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  reviewer_id TEXT REFERENCES taskms_profiles(id),
  decision TEXT NOT NULL CHECK (decision IN ('Approved', 'Returned')),
  remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_checklist (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  label TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES taskms_profiles(id),
  done_by TEXT REFERENCES taskms_profiles(id),
  done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_evidence (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'Link',
  r2_key TEXT,
  created_by TEXT REFERENCES taskms_profiles(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_notices (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'Normal',
  target_type TEXT NOT NULL DEFAULT 'all' CHECK (target_type IN ('all', 'user', 'department', 'manager_team')),
  target_user_id TEXT REFERENCES taskms_profiles(id),
  target_department_id TEXT REFERENCES taskms_departments(id),
  target_manager_id TEXT REFERENCES taskms_profiles(id),
  start_date TEXT,
  end_date TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES taskms_profiles(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_notice_reads (
  notice_id TEXT NOT NULL REFERENCES taskms_notices(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  read_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (notice_id, user_id)
);

CREATE TABLE IF NOT EXISTS taskms_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'task',
  task_id TEXT REFERENCES taskms_tasks(id),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES taskms_profiles(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_recurring_rules (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'Normal',
  assignee_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  frequency TEXT NOT NULL CHECK (frequency IN ('Daily', 'Weekly', 'Monthly')),
  next_run TEXT NOT NULL,
  holiday_behavior TEXT NOT NULL DEFAULT 'Next Working Day',
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES taskms_profiles(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_recurring_runs (
  rule_id TEXT NOT NULL REFERENCES taskms_recurring_rules(id),
  run_date TEXT NOT NULL,
  task_id TEXT REFERENCES taskms_tasks(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (rule_id, run_date)
);

CREATE TABLE IF NOT EXISTS taskms_task_timers (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  state TEXT NOT NULL DEFAULT 'ready' CHECK (state IN ('ready', 'running', 'paused', 'stopped')),
  elapsed_seconds INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  last_resumed_at TEXT,
  ended_at TEXT,
  estimate_minutes INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(task_id, user_id)
);

CREATE TABLE IF NOT EXISTS taskms_task_timer_events (
  id TEXT PRIMARY KEY,
  timer_id TEXT NOT NULL REFERENCES taskms_task_timers(id),
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  actor_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  event_type TEXT NOT NULL,
  reason TEXT,
  seconds_total INTEGER NOT NULL DEFAULT 0,
  request_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_time_reviews (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  reviewer_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  logged_seconds INTEGER NOT NULL,
  verified_seconds INTEGER NOT NULL,
  remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_working_calendars (
  unit_id TEXT PRIMARY KEY REFERENCES taskms_business_units(id),
  weekly_off TEXT NOT NULL DEFAULT '[6]',
  updated_by TEXT REFERENCES taskms_profiles(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_work_holidays (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES taskms_profiles(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_holiday_work_authorizations (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  work_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  authorized_by TEXT REFERENCES taskms_profiles(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(task_id, user_id, work_date)
);

CREATE TABLE IF NOT EXISTS taskms_work_plans (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  title TEXT NOT NULL,
  description TEXT,
  period_type TEXT NOT NULL CHECK (period_type IN ('Daily', 'Weekly', 'Monthly')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Published', 'Archived')),
  created_by TEXT REFERENCES taskms_profiles(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_work_plan_items (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES taskms_work_plans(id),
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  planned_date TEXT NOT NULL,
  planned_minutes INTEGER NOT NULL DEFAULT 0,
  target_outcome TEXT,
  carried_from_id TEXT REFERENCES taskms_work_plan_items(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_work_plan_revisions (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES taskms_work_plans(id),
  item_id TEXT REFERENCES taskms_work_plan_items(id),
  changed_by TEXT REFERENCES taskms_profiles(id),
  description TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_task_elapsed_clocks (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  cycle INTEGER NOT NULL DEFAULT 1,
  started_at TEXT NOT NULL,
  stopped_at TEXT,
  stop_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_staff_break_intervals (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES taskms_tasks(id),
  timer_id TEXT NOT NULL REFERENCES taskms_task_timers(id),
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  user_id TEXT NOT NULL REFERENCES taskms_profiles(id),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_work_achievements (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL REFERENCES taskms_business_units(id),
  title TEXT NOT NULL,
  description TEXT,
  achieved_at TEXT NOT NULL,
  project_id TEXT REFERENCES taskms_projects(id),
  task_id TEXT REFERENCES taskms_tasks(id),
  evidence_url TEXT,
  created_by TEXT REFERENCES taskms_profiles(id),
  request_id TEXT UNIQUE,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_taskms_tasks_unit ON taskms_tasks(unit_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_assignees_task ON taskms_task_assignees(task_id);
CREATE INDEX IF NOT EXISTS idx_taskms_assignees_user ON taskms_task_assignees(user_id);
CREATE INDEX IF NOT EXISTS idx_taskms_notifications_user ON taskms_notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_members_user ON taskms_unit_memberships(user_id, unit_id);
CREATE INDEX IF NOT EXISTS idx_taskms_timers_task ON taskms_task_timers(task_id);
CREATE INDEX IF NOT EXISTS idx_taskms_notes_task ON taskms_task_notes(task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_timeline_task ON taskms_task_timeline(task_id, created_at DESC);

-- Seed default business units (matches original Global Era TaskMS)
INSERT OR IGNORE INTO taskms_business_units (id, code, name, description, color) VALUES
  ('unit-training', 'TRAINING', 'Training & Academy', 'Default Global Era Training operations', '#2463eb'),
  ('unit-it', 'IT_TECH', 'IT & Digital Services', 'Software, websites, and automation', '#0891b2'),
  ('unit-consult', 'CONSULT', 'Consulting & Legal', 'Business registration and compliance', '#7c3aed'),
  ('unit-media', 'MEDIA', 'Media & Marketing', 'Campaigns, content, and branding', '#ea580c'),
  ('unit-ops', 'OPERATIONS', 'Operations & Admin', 'General administration and finance', '#16a34a');

INSERT OR IGNORE INTO taskms_working_calendars (unit_id, weekly_off) VALUES
  ('unit-training', '[6]'),
  ('unit-it', '[6]'),
  ('unit-consult', '[6]'),
  ('unit-media', '[6]'),
  ('unit-ops', '[6]');

INSERT OR IGNORE INTO taskms_departments (id, unit_id, name) VALUES
  ('dept-gen', 'unit-training', 'General'),
  ('dept-mgmt', 'unit-training', 'Management');
