-- Global Era TaskMS — Live Android Auto-Update (OTA) Configuration
CREATE TABLE IF NOT EXISTS taskms_app_releases (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL DEFAULT '2.1.0',
  build_number INTEGER NOT NULL DEFAULT 3,
  force_update INTEGER NOT NULL DEFAULT 0,
  apk_url TEXT NOT NULL DEFAULT 'https://github.com/globalgemss/globalera-taskms/actions',
  release_notes TEXT NOT NULL DEFAULT 'Super Admin Console (9 Quotas, 15 Module Toggles, Global Users), Phone OTP + 6-Digit PIN, Auto-Update OTA.',
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT OR IGNORE INTO taskms_app_releases (id, version, build_number, force_update, apk_url, release_notes)
VALUES (
  'android',
  '2.1.0',
  3,
  0,
  'https://github.com/globalgemss/globalera-taskms/actions',
  'Super Admin Console (9 Quotas, 15 Module Toggles, Global Users), Phone OTP + 6-Digit PIN, Auto-Update OTA.'
);
