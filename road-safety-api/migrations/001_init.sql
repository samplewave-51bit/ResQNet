CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role VARCHAR(32) NOT NULL CHECK (role IN ('BYSTANDER', 'AMBULANCE', 'PROFESSIONAL', 'ADMIN')),
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(24) UNIQUE NOT NULL,
  email VARCHAR(255),
  password_hash VARCHAR(255) NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  consent_location_share BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS responder_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  responder_type VARCHAR(32) NOT NULL CHECK (responder_type IN ('AMBULANCE', 'PROFESSIONAL')),
  vehicle_number VARCHAR(40),
  license_or_cert_id VARCHAR(80) NOT NULL,
  verification_status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING', 'VERIFIED', 'SUSPENDED')),
  operational_status VARCHAR(32) NOT NULL DEFAULT 'OFFLINE' CHECK (
    operational_status IN (
      'AVAILABLE', 'DISPATCHED', 'EN_ROUTE_TO_SCENE', 'ON_SCENE',
      'TRANSPORTING', 'RETURNING', 'ON_BREAK', 'MAINTENANCE', 'OFFLINE'
    )
  ),
  current_location GEOGRAPHY(Point, 4326),
  current_grid_id VARCHAR(32),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_responder_profiles_grid_status
  ON responder_profiles (current_grid_id, operational_status);

CREATE TABLE IF NOT EXISTS grid_zones (
  grid_id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(160),
  risk_level VARCHAR(16) NOT NULL CHECK (risk_level IN ('HIGH', 'MEDIUM', 'NORMAL')),
  min_ambulances INT NOT NULL DEFAULT 2,
  boundary_geojson JSONB NOT NULL,
  center_point GEOGRAPHY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bystander_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  bystander_session_hash VARCHAR(128),
  bystander_phone_temp VARCHAR(24),
  location GEOGRAPHY(Point, 4326) NOT NULL,
  grid_id VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (
    status IN (
      'REPORTED', 'ALERTING', 'DISPATCHED', 'EN_ROUTE',
      'ARRIVED_ON_SCENE', 'TRANSPORTING', 'RESOLVED', 'CANCELLED', 'FALSE_ALARM'
    )
  ),
  severity_estimate VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN',
  optional_details JSONB,
  assigned_ambulance_id UUID REFERENCES users(id) ON DELETE SET NULL,
  version INT NOT NULL DEFAULT 0,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ,
  arrived_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS incident_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  responder_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_role VARCHAR(32) NOT NULL CHECK (assignment_role IN ('PRIMARY_AMBULANCE', 'FIRST_RESPONDER_PRO')),
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED', 'COMPLETED')),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Critical concurrency lock: guarantees at most 1 active primary ambulance per incident
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_primary_ambulance
  ON incident_assignments (incident_id)
  WHERE assignment_role = 'PRIMARY_AMBULANCE' AND status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS incident_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  storage_key VARCHAR(255) NOT NULL,
  media_type VARCHAR(16) NOT NULL CHECK (media_type IN ('VIDEO', 'IMAGE')),
  mime_type VARCHAR(64) NOT NULL,
  size_bytes BIGINT NOT NULL,
  upload_status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (upload_status IN ('PENDING', 'UPLOADED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  actor_role VARCHAR(32),
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_id VARCHAR(80) NOT NULL,
  metadata JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
