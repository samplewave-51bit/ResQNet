-- Idempotency key column for crash-safe external emergency bridge deliveries
ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS external_ref_id VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_incidents_external_ref_id
  ON incidents (external_ref_id)
  WHERE external_ref_id IS NOT NULL;
