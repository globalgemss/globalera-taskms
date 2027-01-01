-- Additive migration: Profile Photo (Cloudflare R2 URL) for Team & Users People View
-- Existing profiles remain untouched (avatar_url defaults to NULL -> initials fallback).

ALTER TABLE taskms_profiles ADD COLUMN avatar_url TEXT;
