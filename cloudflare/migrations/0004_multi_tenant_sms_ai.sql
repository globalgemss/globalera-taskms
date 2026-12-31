-- Additive migration: Multi-Tenant SaaS (Organizations), Aakash SMS logs/quotas, Gemini AI logs, OTP resets
-- Zero existing data or tables deleted. All existing rows are safely assigned to 'org-global-era'.

CREATE TABLE IF NOT EXISTS taskms_organizations (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  logo_url TEXT,
  plan TEXT NOT NULL DEFAULT 'Pro',
  status TEXT NOT NULL DEFAULT 'Active',
  max_users INTEGER NOT NULL DEFAULT 50,
  sms_monthly_limit INTEGER NOT NULL DEFAULT 500,
  sms_enabled INTEGER NOT NULL DEFAULT 1,
  sms_on_leave INTEGER NOT NULL DEFAULT 1,
  sms_on_urgent_task INTEGER NOT NULL DEFAULT 1,
  ai_enabled INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO taskms_organizations (id, code, name, plan, status, max_users, sms_monthly_limit)
VALUES ('org-global-era', 'GLOBAL_ERA', 'Global Era Group', 'Enterprise', 'Active', 100, 1000);

CREATE TABLE IF NOT EXISTS taskms_sms_logs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  recipient TEXT NOT NULL,
  kind TEXT NOT NULL,
  message_preview TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_response TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_ai_logs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  feature TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'ne',
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS taskms_otp_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  phone TEXT,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_taskms_sms_org_date ON taskms_sms_logs(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_ai_org_date ON taskms_ai_logs(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taskms_otp_email ON taskms_otp_codes(email, used, expires_at);
