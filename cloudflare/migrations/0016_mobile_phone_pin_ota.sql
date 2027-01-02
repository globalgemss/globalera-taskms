-- 0016: Mobile App Phone OTP (Aakash SMS) + 6-digit Quick PIN (additive only)

ALTER TABLE taskms_profiles ADD COLUMN app_pin_hash TEXT;
ALTER TABLE taskms_profiles ADD COLUMN app_pin_salt TEXT;

CREATE TABLE IF NOT EXISTS taskms_phone_otps (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_taskms_otps_phone ON taskms_phone_otps(phone, created_at);
