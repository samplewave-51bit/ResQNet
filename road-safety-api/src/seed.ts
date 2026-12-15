import { Pool } from 'pg';
import {
  getBengaluruSeedGrids,
  getGridCenter,
  getGridId,
} from '@samplewave-51bit/dispatch-core';
import { loadConfig } from './config.js';
import { hashPassword } from './auth.js';

async function seed() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    console.log('No DATABASE_URL set; MemoryDispatchStore auto-seeds on startup.');
    return;
  }

  const pool = new Pool({ connectionString: config.databaseUrl });
  try {
    const zones = getBengaluruSeedGrids();
    for (const z of zones) {
      const center = getGridCenter(z.gridId);
      await pool.query(
        `INSERT INTO grid_zones (grid_id, name, risk_level, min_ambulances, boundary_geojson, center_point)
         VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography)
         ON CONFLICT (grid_id) DO NOTHING`,
        [z.gridId, z.name, z.riskLevel, z.minAmbulances, JSON.stringify([]), center.longitude, center.latitude],
      );
    }

    const passwordHash = await hashPassword('Password123!');
    const adminRes = await pool.query(
      `INSERT INTO users (role, name, phone, email, password_hash, is_verified)
       VALUES ('ADMIN', 'Bengaluru Ops Control', '+919900000001', 'ops@roadsafety.local', $1, true)
       ON CONFLICT (phone) DO NOTHING RETURNING id`,
      [passwordHash],
    );

    const silkBoard = getGridCenter(zones[0]!.gridId);
    const seedUnits = [
      { name: 'KA-01-EM-1081 (Silk Board)', phone: '+919900000101', vehicle: 'KA-01-G-1081', loc: silkBoard },
      { name: 'KA-01-EM-1082 (Silk Board)', phone: '+919900000102', vehicle: 'KA-01-G-1082', loc: silkBoard },
    ];

    for (const unit of seedUnits) {
      const uRes = await pool.query(
        `INSERT INTO users (role, name, phone, password_hash, is_verified)
         VALUES ('AMBULANCE', $1, $2, $3, true)
         ON CONFLICT (phone) DO NOTHING RETURNING id`,
        [unit.name, unit.phone, passwordHash],
      );
      if (uRes.rowCount && uRes.rows[0]) {
        await pool.query(
          `INSERT INTO responder_profiles (user_id, responder_type, vehicle_number, license_or_cert_id, verification_status, operational_status, current_location, current_grid_id)
           VALUES ($1, 'AMBULANCE', $2, $3, 'VERIFIED', 'AVAILABLE', ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography, $6)
           ON CONFLICT (user_id) DO NOTHING`,
          [uRes.rows[0].id, unit.vehicle, unit.vehicle, unit.loc.longitude, unit.loc.latitude, getGridId(unit.loc)],
        );
      }
    }
    console.log('Seed completed', { adminCreated: (adminRes.rowCount ?? 0) > 0, zones: zones.length });
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
