import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { signRiderJwt } from '../../plugins/auth.js';

const EmergencyContactInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(32),
  relationship: z.string().trim().min(1).max(64).default('Family'),
  priority: z.number().int().min(1).max(10).default(1),
});

const UpsertProfileSchema = z.object({
  riderId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(32),
  bloodGroup: z.string().trim().min(1).max(12).default('UNKNOWN'),
  allergies: z.string().trim().max(500).default('None known'),
  medicalConditions: z.string().trim().max(500).default('None known'),
  emergencyNotes: z.string().trim().max(500).default(''),
  vehicleType: z.enum(['TWO_WHEELER', 'FOUR_WHEELER']).default('TWO_WHEELER'),
  vehiclePlate: z.string().trim().max(32).default(''),
  helmetBluetoothMac: z.string().trim().max(64).optional().nullable(),
  consentAutoDispatch: z.boolean().default(true),
  emergencyContacts: z.array(EmergencyContactInputSchema).max(5).optional(),
});

const RegisterRiderSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(32),
});

export function registerProfileRoutes(
  app: FastifyInstance,
  pool: Pool,
  authenticateRider: preHandlerHookHandler,
  jwtSecret: string
): void {
  // Public onboarding endpoint: registers a brand-new rider and returns a signed JWT.
  // Rejects existing phone numbers with 409 so callers can never mint tokens for existing accounts.
  app.post('/api/v1/self/auth/register', async (request, reply) => {
    const parsed = RegisterRiderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const { fullName, phone } = parsed.data;
    const inserted = await pool.query<{ rider_id: string; full_name: string; phone: string }>(
      `INSERT INTO rider_medical_profiles (full_name, phone)
       VALUES ($1, $2)
       ON CONFLICT (phone) DO NOTHING
       RETURNING rider_id, full_name, phone`,
      [fullName, phone]
    );

    if (inserted.rowCount === 0) {
      return reply.status(409).send({ error: 'PHONE_ALREADY_REGISTERED' });
    }

    const row = inserted.rows[0];
    const accessToken = signRiderJwt(row.rider_id, jwtSecret, '24h', 'RIDER');
    return reply.status(201).send({
      riderId: row.rider_id,
      fullName: row.full_name,
      phone: row.phone,
      accessToken,
    });
  });

  app.put(
    '/api/v1/self/profile',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const parsed = UpsertProfileSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: 'VALIDATION_ERROR',
          details: parsed.error.flatten(),
        });
      }

      const authRiderId = request.rider!.userId;
      const input = parsed.data;
      if (input.riderId && input.riderId !== authRiderId) {
        return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot modify another rider profile' });
      }

      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        const conflictPhone = await client.query<{ rider_id: string }>(
          `SELECT rider_id FROM rider_medical_profiles WHERE phone = $1 AND rider_id <> $2`,
          [input.phone, authRiderId]
        );
        if ((conflictPhone.rowCount ?? 0) > 0) {
          await client.query('ROLLBACK');
          return reply.status(409).send({ error: 'PHONE_ALREADY_IN_USE' });
        }

        const profileRes = await client.query<{
          rider_id: string;
          full_name: string;
          phone: string;
          blood_group: string;
          allergies: string;
          medical_conditions: string;
          emergency_notes: string;
          vehicle_type: string;
          vehicle_plate: string;
          helmet_bluetooth_mac: string | null;
          consent_auto_dispatch: boolean;
        }>(
          `INSERT INTO rider_medical_profiles (
             rider_id, full_name, phone, blood_group, allergies,
             medical_conditions, emergency_notes, vehicle_type, vehicle_plate,
             helmet_bluetooth_mac, consent_auto_dispatch
           )
           VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (rider_id) DO UPDATE SET
             full_name = EXCLUDED.full_name,
             phone = EXCLUDED.phone,
             blood_group = EXCLUDED.blood_group,
             allergies = EXCLUDED.allergies,
             medical_conditions = EXCLUDED.medical_conditions,
             emergency_notes = EXCLUDED.emergency_notes,
             vehicle_type = EXCLUDED.vehicle_type,
             vehicle_plate = EXCLUDED.vehicle_plate,
             helmet_bluetooth_mac = EXCLUDED.helmet_bluetooth_mac,
             consent_auto_dispatch = EXCLUDED.consent_auto_dispatch,
             updated_at = NOW()
           RETURNING rider_id, full_name, phone, blood_group, allergies,
                     medical_conditions, emergency_notes, vehicle_type, vehicle_plate,
                     helmet_bluetooth_mac, consent_auto_dispatch`,
          [
            authRiderId,
            input.fullName,
            input.phone,
            input.bloodGroup,
            input.allergies,
            input.medicalConditions,
            input.emergencyNotes,
            input.vehicleType,
            input.vehiclePlate,
            input.helmetBluetoothMac ?? null,
            input.consentAutoDispatch,
          ]
        );

        const profile = profileRes.rows[0];

        if (input.emergencyContacts) {
          await client.query(`DELETE FROM emergency_contacts WHERE rider_id = $1`, [
            profile.rider_id,
          ]);

          for (const contact of input.emergencyContacts) {
            await client.query(
              `INSERT INTO emergency_contacts (rider_id, name, phone, relationship, priority)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (rider_id, phone) DO UPDATE SET
                 name = EXCLUDED.name,
                 relationship = EXCLUDED.relationship,
                 priority = EXCLUDED.priority`,
              [profile.rider_id, contact.name, contact.phone, contact.relationship, contact.priority]
            );
          }
        }

        const contactsRes = await client.query<{
          id: string;
          name: string;
          phone: string;
          relationship: string;
          priority: number;
        }>(
          `SELECT id, name, phone, relationship, priority
           FROM emergency_contacts
           WHERE rider_id = $1
           ORDER BY priority ASC, created_at ASC`,
          [profile.rider_id]
        );

        await client.query('COMMIT');

        return reply.status(200).send({
          riderId: profile.rider_id,
          fullName: profile.full_name,
          phone: profile.phone,
          bloodGroup: profile.blood_group,
          allergies: profile.allergies,
          medicalConditions: profile.medical_conditions,
          emergencyNotes: profile.emergency_notes,
          vehicleType: profile.vehicle_type,
          vehiclePlate: profile.vehicle_plate,
          helmetBluetoothMac: profile.helmet_bluetooth_mac,
          consentAutoDispatch: profile.consent_auto_dispatch,
          emergencyContacts: contactsRes.rows,
        });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
  );

  async function handleGetProfile(riderId: string, reply: import('fastify').FastifyReply) {
    const profileRes = await pool.query<{
      rider_id: string;
      full_name: string;
      phone: string;
      blood_group: string;
      allergies: string;
      medical_conditions: string;
      emergency_notes: string;
      vehicle_type: string;
      vehicle_plate: string;
      helmet_bluetooth_mac: string | null;
      consent_auto_dispatch: boolean;
    }>(
      `SELECT rider_id, full_name, phone, blood_group, allergies,
              medical_conditions, emergency_notes, vehicle_type, vehicle_plate,
              helmet_bluetooth_mac, consent_auto_dispatch
       FROM rider_medical_profiles
       WHERE rider_id = $1`,
      [riderId]
    );

    if (profileRes.rowCount === 0) {
      return reply.status(404).send({ error: 'PROFILE_NOT_FOUND' });
    }

    const contactsRes = await pool.query<{
      id: string;
      name: string;
      phone: string;
      relationship: string;
      priority: number;
    }>(
      `SELECT id, name, phone, relationship, priority
       FROM emergency_contacts
       WHERE rider_id = $1
       ORDER BY priority ASC, created_at ASC`,
      [riderId]
    );

    const p = profileRes.rows[0];
    return reply.status(200).send({
      riderId: p.rider_id,
      fullName: p.full_name,
      phone: p.phone,
      bloodGroup: p.blood_group,
      allergies: p.allergies,
      medicalConditions: p.medical_conditions,
      emergencyNotes: p.emergency_notes,
      vehicleType: p.vehicle_type,
      vehiclePlate: p.vehicle_plate,
      helmetBluetoothMac: p.helmet_bluetooth_mac,
      consentAutoDispatch: p.consent_auto_dispatch,
      emergencyContacts: contactsRes.rows,
    });
  }

  app.get(
    '/api/v1/self/profile',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      return handleGetProfile(request.rider!.userId, reply);
    }
  );

  app.get<{ Params: { riderId: string } }>(
    '/api/v1/self/profile/:riderId',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const idCheck = z.string().uuid().safeParse(request.params.riderId);
      if (!idCheck.success) {
        return reply.status(400).send({ error: 'INVALID_RIDER_ID' });
      }
      if (idCheck.data !== request.rider!.userId) {
        return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot read another rider profile' });
      }

      return handleGetProfile(idCheck.data, reply);
    }
  );
}
