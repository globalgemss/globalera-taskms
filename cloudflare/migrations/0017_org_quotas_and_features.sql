-- Global Era TaskMS — Multi-Tenant SaaS Quotas, Feature Toggles & Multi-Location Geofence
-- Additive-only migration on isolated taskms_* tables.

ALTER TABLE taskms_organizations ADD COLUMN max_workspaces INTEGER NOT NULL DEFAULT 2;
ALTER TABLE taskms_organizations ADD COLUMN max_projects INTEGER NOT NULL DEFAULT 5;
ALTER TABLE taskms_organizations ADD COLUMN max_storage_mb INTEGER NOT NULL DEFAULT 100;
ALTER TABLE taskms_organizations ADD COLUMN max_file_size_mb INTEGER NOT NULL DEFAULT 10;
ALTER TABLE taskms_organizations ADD COLUMN ai_monthly_limit INTEGER NOT NULL DEFAULT 50;
ALTER TABLE taskms_organizations ADD COLUMN max_biometric_devices INTEGER NOT NULL DEFAULT 1;
ALTER TABLE taskms_organizations ADD COLUMN max_office_locations INTEGER NOT NULL DEFAULT 1;
ALTER TABLE taskms_organizations ADD COLUMN features_json TEXT NOT NULL DEFAULT '{}';

-- Ensure existing primary org (Global Era) keeps generous limits so current live work is never blocked
UPDATE taskms_organizations
SET max_workspaces = 10,
    max_projects = 50,
    max_users = 50,
    max_storage_mb = 2048,
    max_file_size_mb = 25,
    sms_monthly_limit = 500,
    ai_monthly_limit = 500,
    max_biometric_devices = 5,
    max_office_locations = 5
WHERE id = 'org-global-era';

-- Multi-Branch Office GPS Geofence Locations (controlled by max_office_locations quota)
CREATE TABLE IF NOT EXISTS taskms_org_locations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  radius_m INTEGER NOT NULL DEFAULT 120,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_taskms_org_locations_org ON taskms_org_locations(org_id);
