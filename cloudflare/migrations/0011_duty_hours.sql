-- 0011: Company default duty hours + optional per-staff shift override (additive only)
ALTER TABLE taskms_organizations ADD COLUMN duty_start_time TEXT DEFAULT '10:00';
ALTER TABLE taskms_organizations ADD COLUMN duty_end_time TEXT DEFAULT '17:00';
ALTER TABLE taskms_organizations ADD COLUMN weekly_off_days TEXT DEFAULT '6';

ALTER TABLE taskms_profiles ADD COLUMN duty_start_time TEXT;
ALTER TABLE taskms_profiles ADD COLUMN duty_end_time TEXT;
ALTER TABLE taskms_profiles ADD COLUMN weekly_off_days TEXT;
