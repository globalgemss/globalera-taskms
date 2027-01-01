-- Additive migration: Direct Biometric Device Sync (ZKTeco/eSSL ADMS iclock + JSON Webhook)
-- Zero impact on existing tables or attendance records.

CREATE TABLE IF NOT EXISTS taskms_biometric_devices (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  name TEXT NOT NULL,
  serial_no TEXT NOT NULL UNIQUE,
  api_token_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT,
  last_punch_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_taskms_bio_devices_org
  ON taskms_biometric_devices (org_id, is_active);

ALTER TABLE taskms_profiles ADD COLUMN biometric_enroll_id TEXT;
