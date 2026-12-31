-- Additive migration: Notice Studio visual styling, display motion, project scope & time window
-- Existing notices remain untouched with safe defaults.

ALTER TABLE taskms_notices ADD COLUMN bg_color TEXT;
ALTER TABLE taskms_notices ADD COLUMN text_color TEXT;
ALTER TABLE taskms_notices ADD COLUMN display_style TEXT DEFAULT 'card';
ALTER TABLE taskms_notices ADD COLUMN project_id TEXT;
ALTER TABLE taskms_notices ADD COLUMN start_time TEXT;
ALTER TABLE taskms_notices ADD COLUMN end_time TEXT;
