-- Additive migration: Private 1-on-1 Direct Messages in Team Chat
-- Existing workspace & project room messages remain untouched (recipient_id IS NULL).

ALTER TABLE taskms_chat_messages ADD COLUMN recipient_id TEXT;

CREATE INDEX IF NOT EXISTS idx_taskms_chat_dm
  ON taskms_chat_messages (org_id, sender_id, recipient_id, created_at);
