-- Additive migration: Attendance & Leave Management tables
-- Preserves all existing tables and data.

CREATE TABLE IF NOT EXISTS taskms_attendance (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  check_in_at TEXT NOT NULL,
  check_out_at TEXT,
  worked_minutes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Present',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(user_id, work_date)
);

CREATE TABLE IF NOT EXISTS taskms_leave_requests (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  leave_type TEXT NOT NULL DEFAULT 'Casual',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  reviewed_by TEXT,
  reviewed_at TEXT,
  remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_taskms_attendance_unit_date ON taskms_attendance(unit_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_attendance_user_date ON taskms_attendance(user_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_leave_unit_status ON taskms_leave_requests(unit_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_leave_user ON taskms_leave_requests(user_id, created_at DESC);
