-- Additive migration: Attendance GPS Geofence & Office Wi-Fi IP Lock
-- Existing organizations & attendance rows remain untouched (attendance_mode defaults to 'open').

ALTER TABLE taskms_organizations ADD COLUMN office_lat REAL;
ALTER TABLE taskms_organizations ADD COLUMN office_lng REAL;
ALTER TABLE taskms_organizations ADD COLUMN office_radius_m INTEGER DEFAULT 120;
ALTER TABLE taskms_organizations ADD COLUMN office_ip_allowlist TEXT;
ALTER TABLE taskms_organizations ADD COLUMN attendance_mode TEXT DEFAULT 'open';

ALTER TABLE taskms_attendance ADD COLUMN check_in_lat REAL;
ALTER TABLE taskms_attendance ADD COLUMN check_in_lng REAL;
ALTER TABLE taskms_attendance ADD COLUMN check_in_ip TEXT;
ALTER TABLE taskms_attendance ADD COLUMN distance_m INTEGER;
