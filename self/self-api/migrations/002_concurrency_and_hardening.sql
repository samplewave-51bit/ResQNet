-- 002_concurrency_and_hardening.sql
-- Adds atomic DISPATCHING claim tracking, per-rider active crash dedup, and webhook replay protection.

DO $$
DECLARE
  con_name text;
BEGIN
  SELECT c.conname INTO con_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  WHERE t.relname = 'crash_candidates'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%VERIFYING%';

  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE crash_candidates DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE crash_candidates
  ADD CONSTRAINT chk_crash_candidates_status
  CHECK (status IN (
    'VERIFYING',
    'IVR_CALLED',
    'DISPATCHING',
    'CANCELLED_BY_RIDER',
    'CANCELLED_BY_IVR',
    'CANCELLED_MOTION_RESUMED',
    'DISPATCHED',
    'SILENT_CONTACT_ALERTED',
    'RESOLVED'
  ));

ALTER TABLE crash_candidates
  ADD COLUMN IF NOT EXISTS previous_status VARCHAR(40),
  ADD COLUMN IF NOT EXISTS dispatch_claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '45 seconds');

CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_crash_candidate_per_rider
  ON crash_candidates (rider_id)
  WHERE status IN ('VERIFYING', 'IVR_CALLED', 'SILENT_CONTACT_ALERTED', 'DISPATCHING');

CREATE TABLE IF NOT EXISTS processed_webhook_events (
  event_key VARCHAR(255) PRIMARY KEY,
  endpoint VARCHAR(64) NOT NULL,
  response_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
