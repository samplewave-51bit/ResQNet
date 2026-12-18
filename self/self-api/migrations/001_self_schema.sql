CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

CREATE TABLE IF NOT EXISTS rider_medical_profiles (
  rider_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL UNIQUE,
  blood_group VARCHAR(12) NOT NULL DEFAULT 'UNKNOWN',
  allergies TEXT NOT NULL DEFAULT 'None known',
  medical_conditions TEXT NOT NULL DEFAULT 'None known',
  emergency_notes TEXT NOT NULL DEFAULT '',
  vehicle_type VARCHAR(24) NOT NULL DEFAULT 'TWO_WHEELER'
    CHECK (vehicle_type IN ('TWO_WHEELER', 'FOUR_WHEELER')),
  vehicle_plate VARCHAR(32) NOT NULL DEFAULT '',
  helmet_bluetooth_mac VARCHAR(64),
  consent_auto_dispatch BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id UUID NOT NULL REFERENCES rider_medical_profiles(rider_id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  relationship VARCHAR(64) NOT NULL DEFAULT 'Family',
  priority INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (rider_id, phone)
);

CREATE INDEX IF NOT EXISTS idx_emergency_contacts_rider
  ON emergency_contacts (rider_id, priority);

CREATE TABLE IF NOT EXISTS ride_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id UUID NOT NULL REFERENCES rider_medical_profiles(rider_id) ON DELETE CASCADE,
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'ENDED', 'CRASH_SUSPECTED', 'SIGNAL_LOST')),
  last_lat DOUBLE PRECISION NOT NULL,
  last_lng DOUBLE PRECISION NOT NULL,
  last_speed_kmh DOUBLE PRECISION NOT NULL DEFAULT 0,
  last_battery_pct INT NOT NULL DEFAULT 100,
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ride_sessions_active_hb
  ON ride_sessions (status, last_heartbeat_at)
  WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS crash_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id UUID NOT NULL REFERENCES rider_medical_profiles(rider_id) ON DELETE CASCADE,
  ride_session_id UUID NULL REFERENCES ride_sessions(id) ON DELETE SET NULL,
  trigger_type VARCHAR(32) NOT NULL
    CHECK (trigger_type IN ('LAST_GASP', 'CONFIRMED_IMPACT', 'DEAD_MAN_SWITCH', 'OFFLINE_SMS')),
  status VARCHAR(40) NOT NULL DEFAULT 'VERIFYING'
    CHECK (status IN (
      'VERIFYING',
      'IVR_CALLED',
      'CANCELLED_BY_RIDER',
      'CANCELLED_BY_IVR',
      'CANCELLED_MOTION_RESUMED',
      'DISPATCHED',
      'SILENT_CONTACT_ALERTED',
      'RESOLVED'
    )),
  crash_score INT NOT NULL DEFAULT 0,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  telemetry_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  cancel_reason TEXT,
  ivr_call_sid TEXT,
  ivr_outcome TEXT,
  confirm_token VARCHAR(64),
  road_safety_incident_id UUID,
  bystander_token TEXT,
  device_status VARCHAR(48) NOT NULL DEFAULT 'ONLINE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_crash_candidates_rider_status
  ON crash_candidates (rider_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS tunnel_deadzones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(128) NOT NULL UNIQUE,
  boundary GEOGRAPHY(Polygon, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tunnel_deadzones_boundary
  ON tunnel_deadzones USING GIST (boundary);

INSERT INTO tunnel_deadzones (name, boundary)
VALUES (
  'Bengaluru HAL Airport Underpass',
  ST_GeogFromText(
    'POLYGON((77.6640 12.9560, 77.6680 12.9560, 77.6680 12.9600, 77.6640 12.9600, 77.6640 12.9560))'
  )
)
ON CONFLICT (name) DO NOTHING;
