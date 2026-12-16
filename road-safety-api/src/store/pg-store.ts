import { Pool } from 'pg';
import {
  isHeartbeatStale,
  isTerminalIncidentStatus,
  mapIncidentStatusToResponderStatus,
  transitionIncident,
  type AllocatableResponder,
  type Coordinates,
  type GridZoneConfig,
  type IncidentStatus,
  type MediaType,
  type OperationalStatus,
  type OptionalIncidentDetails,
  type ResponderType,
  type SeverityEstimate,
  type UserRole,
  type VerificationStatus,
} from '@samplewave-51bit/dispatch-core';
import type {
  AuditLogInput,
  DispatchStore,
  LicenseReviewStatus,
  MedicalSpecialty,
  StoredAssignment,
  StoredIncident,
  StoredMedia,
  StoredResponderProfile,
  StoredUser,
} from './types.js';

export class PgDispatchStore implements DispatchStore {
  constructor(private readonly pool: Pool) {}

  async createUser(input: {
    username?: string;
    role: UserRole;
    name: string;
    phone: string;
    email?: string;
    passwordHash: string;
    responderType?: ResponderType;
    vehicleNumber?: string;
    licenseOrCertId?: string;
    verificationStatus?: VerificationStatus;
  }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const userRes = await client.query(
        `INSERT INTO users (role, name, phone, email, password_hash, is_verified)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          input.role,
          input.name,
          input.phone,
          input.email ?? null,
          input.passwordHash,
          input.verificationStatus === 'VERIFIED',
        ],
      );
      const u = userRes.rows[0];
      const user: StoredUser = {
        id: u.id,
        username: input.username ?? u.phone,
        role: u.role,
        name: u.name,
        phone: u.phone,
        email: u.email,
        passwordHash: u.password_hash,
        isVerified: u.is_verified,
        consentLocationShare: u.consent_location_share,
        createdAt: u.created_at,
      };

      let responder: StoredResponderProfile | null = null;
      if (input.role === 'AMBULANCE' || input.role === 'PROFESSIONAL') {
        const respRes = await client.query(
          `INSERT INTO responder_profiles (user_id, responder_type, vehicle_number, license_or_cert_id, verification_status, operational_status)
           VALUES ($1, $2, $3, $4, $5, 'AVAILABLE')
           RETURNING *`,
          [
            user.id,
            input.responderType ?? input.role,
            input.vehicleNumber ?? null,
            input.licenseOrCertId ?? 'PENDING-ID',
            input.verificationStatus ?? 'VERIFIED',
          ],
        );
        const r = respRes.rows[0];
        responder = {
          userId: r.user_id,
          responderType: r.responder_type,
          vehicleNumber: r.vehicle_number,
          licenseOrCertId: r.license_or_cert_id,
          verificationStatus: r.verification_status,
          operationalStatus: r.operational_status,
          currentLocation: null,
          currentGridId: r.current_grid_id,
          lastSeenAt: r.last_seen_at,
        };
      }

      await client.query('COMMIT');
      return { user, responder };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async findUserByUsername(username: string) {
    return this.findUserByEmail(username);
  }

  async findUserByPhone(phone: string) {
    const res = await this.pool.query(`SELECT id FROM users WHERE phone = $1`, [
      phone,
    ]);
    if (res.rowCount === 0) return null;
    return this.findUserById(res.rows[0].id);
  }

  async findUserByEmail(email: string) {
    const res = await this.pool.query(`SELECT id FROM users WHERE LOWER(email) = LOWER($1)`, [
      email,
    ]);
    if (res.rowCount === 0) return null;
    return this.findUserById(res.rows[0].id);
  }

  async findUserByGoogleSub(_googleSub: string) {
    return null;
  }

  async completeOnboarding(params: {
    userId: string;
    role: UserRole;
    phone?: string;
    vehicleNumber?: string;
    licenseOrCertId?: string;
    medicalSpecialty?: MedicalSpecialty;
    licenseDocumentName?: string;
  }) {
    await this.pool.query(`UPDATE users SET role = $2 WHERE id = $1`, [
      params.userId,
      params.role,
    ]);
    return this.findUserById(params.userId);
  }

  async updatePractitionerLicense(params: {
    userId: string;
    medicalSpecialty: MedicalSpecialty;
    licenseOrCertId: string;
    licenseDocumentName: string;
  }) {
    const res = await this.pool.query(
      `UPDATE responder_profiles SET license_or_cert_id = $2 WHERE user_id = $1 RETURNING *`,
      [params.userId, params.licenseOrCertId],
    );
    if (res.rowCount === 0) return null;
    const found = await this.findUserById(params.userId);
    return found?.responder ?? null;
  }

  async reviewPractitionerLicense(params: {
    userId: string;
    approved: boolean;
    reason?: string;
  }) {
    const status: VerificationStatus = params.approved ? 'VERIFIED' : 'SUSPENDED';
    await this.pool.query(
      `UPDATE responder_profiles SET verification_status = $2 WHERE user_id = $1`,
      [params.userId, status],
    );
    const found = await this.findUserById(params.userId);
    return found?.responder ?? null;
  }

  async listResponderHistory(responderId: string) {
    const res = await this.pool.query(
      `SELECT a.*, i.*, ST_Y(i.location::geometry) AS lat, ST_X(i.location::geometry) AS lng
       FROM incident_assignments a
       JOIN incidents i ON i.id = a.incident_id
       WHERE a.responder_id = $1
       ORDER BY a.accepted_at DESC`,
      [responderId],
    );
    return res.rows.map((r) => ({
      assignment: {
        id: r.id,
        incidentId: r.incident_id,
        responderId: r.responder_id,
        assignmentRole: r.assignment_role,
        status: r.status,
        acceptedAt: new Date(r.accepted_at),
      },
      incident: {
        id: r.incident_id,
        bystanderUserId: r.bystander_user_id,
        bystanderSessionHash: r.bystander_session_hash,
        bystanderPhoneTemp: r.bystander_phone_temp,
        location: { latitude: r.lat, longitude: r.lng },
        gridId: r.grid_id,
        status: r.status,
        severityEstimate: r.severity_estimate,
        optionalDetails: r.optional_details,
        assignedAmbulanceId: r.assigned_ambulance_id,
        version: r.version,
        reportedAt: new Date(r.reported_at),
        dispatchedAt: r.dispatched_at ? new Date(r.dispatched_at) : null,
        arrivedAt: r.arrived_at ? new Date(r.arrived_at) : null,
        resolvedAt: r.resolved_at ? new Date(r.resolved_at) : null,
      },
    }));
  }

  async listCitizenIncidents(userId: string) {
    const res = await this.pool.query(
      `SELECT *, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
       FROM incidents WHERE bystander_user_id = $1
       ORDER BY reported_at DESC`,
      [userId],
    );
    return res.rows.map((row) => ({
      id: row.id,
      bystanderUserId: row.bystander_user_id,
      bystanderSessionHash: row.bystander_session_hash,
      bystanderPhoneTemp: row.bystander_phone_temp,
      location: { latitude: row.lat, longitude: row.lng },
      gridId: row.grid_id,
      status: row.status,
      severityEstimate: row.severity_estimate,
      optionalDetails: row.optional_details,
      assignedAmbulanceId: row.assigned_ambulance_id,
      version: row.version,
      reportedAt: new Date(row.reported_at),
      dispatchedAt: row.dispatched_at ? new Date(row.dispatched_at) : null,
      arrivedAt: row.arrived_at ? new Date(row.arrived_at) : null,
      resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
    }));
  }

  async listOpenAlertingIncidents() {
    const res = await this.pool.query(
      `SELECT *, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
       FROM incidents WHERE status IN ('ALERTING', 'DISPATCHED')
       ORDER BY reported_at DESC`,
    );
    return res.rows.map((row) => ({
      id: row.id,
      bystanderUserId: row.bystander_user_id,
      bystanderSessionHash: row.bystander_session_hash,
      bystanderPhoneTemp: row.bystander_phone_temp,
      location: { latitude: row.lat, longitude: row.lng },
      gridId: row.grid_id,
      status: row.status,
      severityEstimate: row.severity_estimate,
      optionalDetails: row.optional_details,
      assignedAmbulanceId: row.assigned_ambulance_id,
      version: row.version,
      reportedAt: new Date(row.reported_at),
      dispatchedAt: row.dispatched_at ? new Date(row.dispatched_at) : null,
      arrivedAt: row.arrived_at ? new Date(row.arrived_at) : null,
      resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
    }));
  }

  async findUserById(id: string) {
    const uRes = await this.pool.query(`SELECT * FROM users WHERE id = $1`, [id]);
    if (uRes.rowCount === 0) return null;
    const u = uRes.rows[0];
    const user: StoredUser = {
      id: u.id,
      username: u.email ?? u.phone,
      role: u.role,
      name: u.name,
      phone: u.phone,
      email: u.email,
      passwordHash: u.password_hash,
      isVerified: u.is_verified,
      consentLocationShare: u.consent_location_share,
      createdAt: u.created_at,
    };

    const rRes = await this.pool.query(
      `SELECT *, ST_Y(current_location::geometry) AS lat, ST_X(current_location::geometry) AS lng
       FROM responder_profiles WHERE user_id = $1`,
      [id],
    );
    const responder: StoredResponderProfile | null =
      rRes.rowCount && rRes.rows[0]
        ? {
            userId: rRes.rows[0].user_id,
            responderType: rRes.rows[0].responder_type,
            vehicleNumber: rRes.rows[0].vehicle_number,
            licenseOrCertId: rRes.rows[0].license_or_cert_id,
            verificationStatus: rRes.rows[0].verification_status,
            operationalStatus: rRes.rows[0].operational_status,
            currentLocation:
              rRes.rows[0].lat !== null && rRes.rows[0].lng !== null
                ? { latitude: rRes.rows[0].lat, longitude: rRes.rows[0].lng }
                : null,
            currentGridId: rRes.rows[0].current_grid_id,
            lastSeenAt: rRes.rows[0].last_seen_at,
          }
        : null;

    return { user, responder };
  }

  async listAllocatableResponders(): Promise<AllocatableResponder[]> {
    const res = await this.pool.query(
      `SELECT user_id, responder_type, verification_status, operational_status,
              ST_Y(current_location::geometry) AS lat,
              ST_X(current_location::geometry) AS lng,
              current_grid_id, last_seen_at
       FROM responder_profiles`,
    );
    return res.rows.map((r) => ({
      userId: r.user_id,
      responderType: r.responder_type,
      verificationStatus: r.verification_status,
      operationalStatus: r.operational_status,
      currentLocation:
        r.lat !== null && r.lng !== null
          ? { latitude: r.lat, longitude: r.lng }
          : null,
      currentGridId: r.current_grid_id,
      lastSeenAt: new Date(r.last_seen_at),
    }));
  }

  async listAllResponders() {
    const res = await this.pool.query(
      `SELECT u.*, r.responder_type, r.vehicle_number, r.license_or_cert_id,
              r.verification_status, r.operational_status, r.current_grid_id, r.last_seen_at,
              ST_Y(r.current_location::geometry) AS lat,
              ST_X(r.current_location::geometry) AS lng
       FROM users u
       JOIN responder_profiles r ON r.user_id = u.id`,
    );
    return res.rows.map((row) => ({
      user: {
        id: row.id,
        username: row.email ?? row.phone,
        role: row.role,
        name: row.name,
        phone: row.phone,
        email: row.email,
        passwordHash: row.password_hash,
        isVerified: row.is_verified,
        consentLocationShare: row.consent_location_share,
        createdAt: row.created_at,
      },
      responder: {
        userId: row.id,
        responderType: row.responder_type,
        vehicleNumber: row.vehicle_number,
        licenseOrCertId: row.license_or_cert_id,
        verificationStatus: row.verification_status,
        operationalStatus: row.operational_status,
        currentLocation:
          row.lat !== null && row.lng !== null
            ? { latitude: row.lat, longitude: row.lng }
            : null,
        currentGridId: row.current_grid_id,
        lastSeenAt: new Date(row.last_seen_at),
      },
    }));
  }

  async updateResponderLocation(params: {
    userId: string;
    location: Coordinates;
    gridId: string;
    now: Date;
  }) {
    const res = await this.pool.query(
      `UPDATE responder_profiles
       SET current_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
           current_grid_id = $4,
           last_seen_at = $5
       WHERE user_id = $1
       RETURNING *`,
      [
        params.userId,
        params.location.longitude,
        params.location.latitude,
        params.gridId,
        params.now,
      ],
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    const activeRes = await this.pool.query(
      `SELECT incident_id FROM incident_assignments
       WHERE responder_id = $1 AND status = 'ACTIVE' LIMIT 1`,
      [params.userId],
    );
    return {
      responder: {
        userId: r.user_id,
        responderType: r.responder_type,
        vehicleNumber: r.vehicle_number,
        licenseOrCertId: r.license_or_cert_id,
        verificationStatus: r.verification_status,
        operationalStatus: r.operational_status,
        currentLocation: params.location,
        currentGridId: r.current_grid_id,
        lastSeenAt: new Date(r.last_seen_at),
      },
      activeIncidentId: activeRes.rows[0]?.incident_id ?? null,
    };
  }

  async updateResponderStatus(params: {
    userId: string;
    operationalStatus: OperationalStatus;
  }) {
    const res = await this.pool.query(
      `UPDATE responder_profiles
       SET operational_status = $2
       WHERE user_id = $1
       RETURNING *, ST_Y(current_location::geometry) AS lat, ST_X(current_location::geometry) AS lng`,
      [params.userId, params.operationalStatus],
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      userId: r.user_id,
      responderType: r.responder_type,
      vehicleNumber: r.vehicle_number,
      licenseOrCertId: r.license_or_cert_id,
      verificationStatus: r.verification_status,
      operationalStatus: r.operational_status,
      currentLocation:
        r.lat !== null && r.lng !== null
          ? { latitude: r.lat, longitude: r.lng }
          : null,
      currentGridId: r.current_grid_id,
      lastSeenAt: new Date(r.last_seen_at),
    };
  }

  async hasActiveAssignment(responderId: string): Promise<boolean> {
    const res = await this.pool.query(
      `SELECT 1 FROM incident_assignments WHERE responder_id = $1 AND status = 'ACTIVE' LIMIT 1`,
      [responderId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async markStaleRespondersOffline(now: Date, thresholdMs: number) {
    const res = await this.pool.query(
      `SELECT user_id, last_seen_at FROM responder_profiles WHERE operational_status != 'OFFLINE'`,
    );
    const staleIds = res.rows
      .filter((r) => isHeartbeatStale(new Date(r.last_seen_at), now, thresholdMs))
      .map((r) => r.user_id as string);

    if (staleIds.length > 0) {
      await this.pool.query(
        `UPDATE responder_profiles SET operational_status = 'OFFLINE' WHERE user_id = ANY($1::uuid[])`,
        [staleIds],
      );
    }
    return staleIds;
  }

  async createIncident(input: {
    bystanderUserId: string | null;
    bystanderPhoneTemp: string | null;
    location: Coordinates;
    gridId: string;
    severityEstimate: SeverityEstimate;
    optionalDetails: OptionalIncidentDetails | null;
    now: Date;
  }): Promise<StoredIncident> {
    const res = await this.pool.query(
      `INSERT INTO incidents (bystander_user_id, bystander_phone_temp, location, grid_id, status, severity_estimate, optional_details, version, reported_at)
       VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, $5, 'ALERTING', $6, $7, 1, $8)
       RETURNING *`,
      [
        input.bystanderUserId,
        input.bystanderPhoneTemp,
        input.location.longitude,
        input.location.latitude,
        input.gridId,
        input.severityEstimate,
        input.optionalDetails ? JSON.stringify(input.optionalDetails) : null,
        input.now,
      ],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      bystanderUserId: row.bystander_user_id,
      bystanderSessionHash: row.bystander_session_hash,
      bystanderPhoneTemp: row.bystander_phone_temp,
      location: input.location,
      gridId: row.grid_id,
      status: row.status,
      severityEstimate: row.severity_estimate,
      optionalDetails: row.optional_details,
      assignedAmbulanceId: row.assigned_ambulance_id,
      version: row.version,
      reportedAt: new Date(row.reported_at),
      dispatchedAt: row.dispatched_at ? new Date(row.dispatched_at) : null,
      arrivedAt: row.arrived_at ? new Date(row.arrived_at) : null,
      resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
    };
  }

  async patchIncident(params: {
    incidentId: string;
    severityEstimate?: SeverityEstimate;
    optionalDetails?: OptionalIncidentDetails;
    bystanderPhoneTemp?: string;
  }) {
    const current = await this.getIncidentWithDetails(params.incidentId);
    if (!current) return null;

    const mergedDetails =
      params.optionalDetails !== undefined
        ? { ...(current.incident.optionalDetails ?? {}), ...params.optionalDetails }
        : current.incident.optionalDetails;

    const res = await this.pool.query(
      `UPDATE incidents
       SET severity_estimate = COALESCE($2, severity_estimate),
           optional_details = $3,
           bystander_phone_temp = COALESCE($4, bystander_phone_temp),
           version = version + 1
       WHERE id = $1
       RETURNING *, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng`,
      [
        params.incidentId,
        params.severityEstimate ?? null,
        mergedDetails ? JSON.stringify(mergedDetails) : null,
        params.bystanderPhoneTemp ?? null,
      ],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      bystanderUserId: row.bystander_user_id,
      bystanderSessionHash: row.bystander_session_hash,
      bystanderPhoneTemp: row.bystander_phone_temp,
      location: { latitude: row.lat, longitude: row.lng },
      gridId: row.grid_id,
      status: row.status,
      severityEstimate: row.severity_estimate,
      optionalDetails: row.optional_details,
      assignedAmbulanceId: row.assigned_ambulance_id,
      version: row.version,
      reportedAt: new Date(row.reported_at),
      dispatchedAt: row.dispatched_at ? new Date(row.dispatched_at) : null,
      arrivedAt: row.arrived_at ? new Date(row.arrived_at) : null,
      resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
    };
  }

  async getIncidentWithDetails(incidentId: string) {
    const iRes = await this.pool.query(
      `SELECT *, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
       FROM incidents WHERE id = $1`,
      [incidentId],
    );
    if (iRes.rowCount === 0) return null;
    const row = iRes.rows[0];
    const incident: StoredIncident = {
      id: row.id,
      bystanderUserId: row.bystander_user_id,
      bystanderSessionHash: row.bystander_session_hash,
      bystanderPhoneTemp: row.bystander_phone_temp,
      location: { latitude: row.lat, longitude: row.lng },
      gridId: row.grid_id,
      status: row.status,
      severityEstimate: row.severity_estimate,
      optionalDetails: row.optional_details,
      assignedAmbulanceId: row.assigned_ambulance_id,
      version: row.version,
      reportedAt: new Date(row.reported_at),
      dispatchedAt: row.dispatched_at ? new Date(row.dispatched_at) : null,
      arrivedAt: row.arrived_at ? new Date(row.arrived_at) : null,
      resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
    };

    const aRes = await this.pool.query(
      `SELECT a.*, u.role, u.name, u.phone, u.email, u.password_hash, u.is_verified, u.consent_location_share, u.created_at,
              r.responder_type, r.vehicle_number, r.license_or_cert_id, r.verification_status, r.operational_status,
              r.current_grid_id, r.last_seen_at,
              ST_Y(r.current_location::geometry) AS r_lat,
              ST_X(r.current_location::geometry) AS r_lng
       FROM incident_assignments a
       JOIN users u ON u.id = a.responder_id
       JOIN responder_profiles r ON r.user_id = a.responder_id
       WHERE a.incident_id = $1 AND a.status = 'ACTIVE'`,
      [incidentId],
    );

    const assignments = aRes.rows.map((r) => ({
      assignment: {
        id: r.id,
        incidentId: r.incident_id,
        responderId: r.responder_id,
        assignmentRole: r.assignment_role,
        status: r.status,
        acceptedAt: new Date(r.accepted_at),
      } satisfies StoredAssignment,
      user: {
        id: r.responder_id,
        username: r.email ?? r.phone,
        role: r.role,
        name: r.name,
        phone: r.phone,
        email: r.email,
        passwordHash: r.password_hash,
        isVerified: r.is_verified,
        consentLocationShare: r.consent_location_share,
        createdAt: new Date(r.created_at),
      } satisfies StoredUser,
      responder: {
        userId: r.responder_id,
        responderType: r.responder_type,
        vehicleNumber: r.vehicle_number,
        licenseOrCertId: r.license_or_cert_id,
        verificationStatus: r.verification_status,
        operationalStatus: r.operational_status,
        currentLocation:
          r.r_lat !== null && r.r_lng !== null
            ? { latitude: r.r_lat, longitude: r.r_lng }
            : null,
        currentGridId: r.current_grid_id,
        lastSeenAt: new Date(r.last_seen_at),
      } satisfies StoredResponderProfile,
    }));

    const mRes = await this.pool.query(
      `SELECT * FROM incident_media WHERE incident_id = $1 ORDER BY created_at ASC`,
      [incidentId],
    );
    const media: StoredMedia[] = mRes.rows.map((m) => ({
      id: m.id,
      incidentId: m.incident_id,
      storageKey: m.storage_key,
      mediaType: m.media_type,
      mimeType: m.mime_type,
      sizeBytes: Number(m.size_bytes),
      uploadStatus: m.upload_status,
      createdAt: new Date(m.created_at),
    }));

    return { incident, assignments, media };
  }

  async acceptIncidentAtomic(params: {
    incidentId: string;
    responderId: string;
    maxProfessionalsPerIncident: number;
    now: Date;
  }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const iRes = await client.query(
        `SELECT *, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
         FROM incidents WHERE id = $1 FOR UPDATE`,
        [params.incidentId],
      );
      if (iRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Incident not found' };
      }

      const rRes = await client.query(
        `SELECT *, ST_Y(current_location::geometry) AS lat, ST_X(current_location::geometry) AS lng
         FROM responder_profiles WHERE user_id = $1 FOR UPDATE`,
        [params.responderId],
      );
      if (rRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Responder profile not found' };
      }

      const row = iRes.rows[0];
      const rRow = rRes.rows[0];

      if (rRow.verification_status !== 'VERIFIED') {
        await client.query('ROLLBACK');
        return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Responder is not verified' };
      }

      if (isTerminalIncidentStatus(row.status)) {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          code: 'INVALID_STATE' as const,
          message: `Cannot accept incident in ${row.status} state`,
        };
      }

      if (rRow.responder_type === 'AMBULANCE') {
        if (row.status !== 'ALERTING' || row.assigned_ambulance_id !== null) {
          await client.query('ROLLBACK');
          return {
            ok: false as const,
            code: 'CONFLICT' as const,
            message: 'Incident already claimed by another ambulance',
          };
        }

        const aRes = await client.query(
          `INSERT INTO incident_assignments (incident_id, responder_id, assignment_role, status, accepted_at)
           VALUES ($1, $2, 'PRIMARY_AMBULANCE', 'ACTIVE', $3)
           RETURNING *`,
          [params.incidentId, params.responderId, params.now],
        );

        const updInc = await client.query(
          `UPDATE incidents
           SET status = 'DISPATCHED',
               assigned_ambulance_id = $2,
               dispatched_at = $3,
               version = version + 1
           WHERE id = $1
           RETURNING *`,
          [params.incidentId, params.responderId, params.now],
        );

        await client.query(
          `UPDATE responder_profiles SET operational_status = 'DISPATCHED' WHERE user_id = $1`,
          [params.responderId],
        );

        await client.query('COMMIT');
        const inc = updInc.rows[0];
        const a = aRes.rows[0];
        return {
          ok: true as const,
          incident: {
            id: inc.id,
            bystanderUserId: inc.bystander_user_id,
            bystanderSessionHash: inc.bystander_session_hash,
            bystanderPhoneTemp: inc.bystander_phone_temp,
            location: { latitude: row.lat, longitude: row.lng },
            gridId: inc.grid_id,
            status: inc.status,
            severityEstimate: inc.severity_estimate,
            optionalDetails: inc.optional_details,
            assignedAmbulanceId: inc.assigned_ambulance_id,
            version: inc.version,
            reportedAt: new Date(inc.reported_at),
            dispatchedAt: new Date(inc.dispatched_at),
            arrivedAt: null,
            resolvedAt: null,
          },
          assignment: {
            id: a.id,
            incidentId: a.incident_id,
            responderId: a.responder_id,
            assignmentRole: a.assignment_role,
            status: a.status,
            acceptedAt: new Date(a.accepted_at),
          },
          responder: {
            userId: rRow.user_id,
            responderType: rRow.responder_type,
            vehicleNumber: rRow.vehicle_number,
            licenseOrCertId: rRow.license_or_cert_id,
            verificationStatus: rRow.verification_status,
            operationalStatus: 'DISPATCHED' as const,
            currentLocation:
              rRow.lat !== null && rRow.lng !== null
                ? { latitude: rRow.lat, longitude: rRow.lng }
                : null,
            currentGridId: rRow.current_grid_id,
            lastSeenAt: new Date(rRow.last_seen_at),
          },
        };
      }

      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM incident_assignments
         WHERE incident_id = $1 AND assignment_role = 'FIRST_RESPONDER_PRO' AND status = 'ACTIVE'`,
        [params.incidentId],
      );
      if (countRes.rows[0].cnt >= params.maxProfessionalsPerIncident) {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          code: 'CONFLICT' as const,
          message: 'Maximum first-responder professionals already assigned',
        };
      }

      const aRes = await client.query(
        `INSERT INTO incident_assignments (incident_id, responder_id, assignment_role, status, accepted_at)
         VALUES ($1, $2, 'FIRST_RESPONDER_PRO', 'ACTIVE', $3)
         RETURNING *`,
        [params.incidentId, params.responderId, params.now],
      );
      await client.query(
        `UPDATE responder_profiles SET operational_status = 'DISPATCHED' WHERE user_id = $1`,
        [params.responderId],
      );
      await client.query('COMMIT');

      const a = aRes.rows[0];
      return {
        ok: true as const,
        incident: {
          id: row.id,
          bystanderUserId: row.bystander_user_id,
          bystanderSessionHash: row.bystander_session_hash,
          bystanderPhoneTemp: row.bystander_phone_temp,
          location: { latitude: row.lat, longitude: row.lng },
          gridId: row.grid_id,
          status: row.status,
          severityEstimate: row.severity_estimate,
          optionalDetails: row.optional_details,
          assignedAmbulanceId: row.assigned_ambulance_id,
          version: row.version,
          reportedAt: new Date(row.reported_at),
          dispatchedAt: row.dispatched_at ? new Date(row.dispatched_at) : null,
          arrivedAt: row.arrived_at ? new Date(row.arrived_at) : null,
          resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
        },
        assignment: {
          id: a.id,
          incidentId: a.incident_id,
          responderId: a.responder_id,
          assignmentRole: a.assignment_role,
          status: a.status,
          acceptedAt: new Date(a.accepted_at),
        },
        responder: {
          userId: rRow.user_id,
          responderType: rRow.responder_type,
          vehicleNumber: rRow.vehicle_number,
          licenseOrCertId: rRow.license_or_cert_id,
          verificationStatus: rRow.verification_status,
          operationalStatus: 'DISPATCHED' as const,
          currentLocation:
            rRow.lat !== null && rRow.lng !== null
              ? { latitude: rRow.lat, longitude: rRow.lng }
              : null,
          currentGridId: rRow.current_grid_id,
          lastSeenAt: new Date(rRow.last_seen_at),
        },
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async transitionIncidentStatus(params: {
    incidentId: string;
    nextStatus: IncidentStatus;
    expectedVersion?: number;
    now: Date;
  }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const iRes = await client.query(
        `SELECT *, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
         FROM incidents WHERE id = $1 FOR UPDATE`,
        [params.incidentId],
      );
      if (iRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Incident not found' };
      }

      const row = iRes.rows[0];
      if (params.expectedVersion !== undefined && row.version !== params.expectedVersion) {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          code: 'STALE_VERSION' as const,
          message: `Expected version ${params.expectedVersion}, actual ${row.version}`,
        };
      }

      const result = transitionIncident(row.status, params.nextStatus);
      if (!result.ok || !result.nextStatus) {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          code: 'INVALID_STATE_TRANSITION' as const,
          message: result.error ?? 'Invalid transition',
        };
      }

      const nextStatus = result.nextStatus;
      const updRes = await client.query(
        `UPDATE incidents
         SET status = $2,
             version = version + 1,
             arrived_at = CASE WHEN $2 = 'ARRIVED_ON_SCENE' AND arrived_at IS NULL THEN $3 ELSE arrived_at END,
             resolved_at = CASE WHEN $4 THEN $3 ELSE resolved_at END,
             assigned_ambulance_id = CASE WHEN $2 = 'ALERTING' THEN NULL ELSE assigned_ambulance_id END
         WHERE id = $1
         RETURNING *`,
        [params.incidentId, nextStatus, params.now, isTerminalIncidentStatus(nextStatus)],
      );

      const aRes = await client.query(
        `SELECT a.responder_id, r.operational_status
         FROM incident_assignments a
         JOIN responder_profiles r ON r.user_id = a.responder_id
         WHERE a.incident_id = $1 AND a.status = 'ACTIVE'`,
        [params.incidentId],
      );

      const updatedResponderIds: string[] = [];
      for (const a of aRes.rows) {
        const nextOpStatus = mapIncidentStatusToResponderStatus(
          nextStatus,
          a.operational_status === 'AVAILABLE' ? 'AVAILABLE' : 'RETURNING',
        );
        await client.query(
          `UPDATE responder_profiles SET operational_status = $2 WHERE user_id = $1`,
          [a.responder_id, nextOpStatus],
        );
        updatedResponderIds.push(a.responder_id);
      }

      if (isTerminalIncidentStatus(nextStatus) || nextStatus === 'ALERTING') {
        await client.query(
          `UPDATE incident_assignments SET status = $2 WHERE incident_id = $1 AND status = 'ACTIVE'`,
          [params.incidentId, nextStatus === 'RESOLVED' ? 'COMPLETED' : 'CANCELLED'],
        );
      }

      await client.query('COMMIT');
      const inc = updRes.rows[0];
      return {
        ok: true as const,
        incident: {
          id: inc.id,
          bystanderUserId: inc.bystander_user_id,
          bystanderSessionHash: inc.bystander_session_hash,
          bystanderPhoneTemp: inc.bystander_phone_temp,
          location: { latitude: row.lat, longitude: row.lng },
          gridId: inc.grid_id,
          status: inc.status,
          severityEstimate: inc.severity_estimate,
          optionalDetails: inc.optional_details,
          assignedAmbulanceId: inc.assigned_ambulance_id,
          version: inc.version,
          reportedAt: new Date(inc.reported_at),
          dispatchedAt: inc.dispatched_at ? new Date(inc.dispatched_at) : null,
          arrivedAt: inc.arrived_at ? new Date(inc.arrived_at) : null,
          resolvedAt: inc.resolved_at ? new Date(inc.resolved_at) : null,
        },
        updatedResponderIds,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createMediaRecord(input: {
    incidentId: string;
    storageKey: string;
    mediaType: MediaType;
    mimeType: string;
    sizeBytes: number;
  }): Promise<StoredMedia> {
    const res = await this.pool.query(
      `INSERT INTO incident_media (incident_id, storage_key, media_type, mime_type, size_bytes)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [input.incidentId, input.storageKey, input.mediaType, input.mimeType, input.sizeBytes],
    );
    const m = res.rows[0];
    return {
      id: m.id,
      incidentId: m.incident_id,
      storageKey: m.storage_key,
      mediaType: m.media_type,
      mimeType: m.mime_type,
      sizeBytes: Number(m.size_bytes),
      uploadStatus: m.upload_status,
      createdAt: new Date(m.created_at),
    };
  }

  async confirmMediaUpload(params: {
    incidentId: string;
    mediaId: string;
    uploadStatus: 'UPLOADED' | 'FAILED';
  }) {
    const res = await this.pool.query(
      `UPDATE incident_media SET upload_status = $3
       WHERE id = $1 AND incident_id = $2
       RETURNING *`,
      [params.mediaId, params.incidentId, params.uploadStatus],
    );
    if (res.rowCount === 0) return null;
    const m = res.rows[0];
    return {
      id: m.id,
      incidentId: m.incident_id,
      storageKey: m.storage_key,
      mediaType: m.media_type,
      mimeType: m.mime_type,
      sizeBytes: Number(m.size_bytes),
      uploadStatus: m.upload_status,
      createdAt: new Date(m.created_at),
    };
  }

  async listGridZones(): Promise<GridZoneConfig[]> {
    const res = await this.pool.query(`SELECT grid_id, name, risk_level, min_ambulances FROM grid_zones`);
    return res.rows.map((r) => ({
      gridId: r.grid_id,
      name: r.name,
      riskLevel: r.risk_level,
      minAmbulances: r.min_ambulances,
    }));
  }

  async appendAuditLog(entry: AuditLogInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, metadata, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        entry.actorId,
        entry.actorRole,
        entry.action,
        entry.targetType,
        entry.targetId,
        entry.metadata ? JSON.stringify(entry.metadata) : null,
        entry.ipAddress ?? null,
      ],
    );
  }

  async listAuditLogs() {
    const res = await this.pool.query(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200`);
    return res.rows.map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      metadata: r.metadata,
      ipAddress: r.ip_address,
      createdAt: new Date(r.created_at),
    }));
  }
}
