import crypto from 'node:crypto';
import {
  getBengaluruSeedGrids,
  getGridCenter,
  getGridId,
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
import bcrypt from 'bcryptjs';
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

export class MemoryDispatchStore implements DispatchStore {
  private readonly users = new Map<string, StoredUser>();
  private readonly usersByUsername = new Map<string, string>();
  private readonly usersByPhone = new Map<string, string>();
  private readonly usersByEmail = new Map<string, string>();
  private readonly usersByGoogleSub = new Map<string, string>();
  private readonly responders = new Map<string, StoredResponderProfile>();
  private readonly incidents = new Map<string, StoredIncident>();
  private readonly assignments: StoredAssignment[] = [];
  private readonly media = new Map<string, StoredMedia>();
  private readonly auditLogs: Array<AuditLogInput & { id: string; createdAt: Date }> = [];
  private readonly gridZones: GridZoneConfig[] = getBengaluruSeedGrids();
  private readonly incidentLocks = new Map<string, Promise<void>>();
  private readonly seededResponderIds = new Set<string>();

  constructor(seedDemoData = true) {
    if (seedDemoData) {
      this.seedSync();
    }
  }

  private seedSync(): void {
    const now = new Date();

    const adminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    this.users.set(adminId, {
      id: adminId,
      username: 'admin',
      role: 'ADMIN',
      name: 'Bengaluru Ops Control',
      phone: '+919900000001',
      email: 'ops@roadsafety.local',
      needsRoleSelection: false,
      passwordHash: bcrypt.hashSync('OpsAdmin#2026!', 8),
      isVerified: true,
      consentLocationShare: true,
      createdAt: now,
    });
    this.usersByUsername.set('admin', adminId);
    this.usersByPhone.set('+919900000001', adminId);
    this.usersByEmail.set('ops@roadsafety.local', adminId);

    const citizenId = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
    this.users.set(citizenId, {
      id: citizenId,
      username: 'citizen',
      role: 'BYSTANDER',
      name: 'Aarav Sharma (Citizen)',
      phone: '+919900000301',
      email: 'citizen@roadsafety.local',
      needsRoleSelection: false,
      passwordHash: bcrypt.hashSync('Citizen@2026!', 8),
      isVerified: true,
      consentLocationShare: true,
      createdAt: now,
    });
    this.usersByUsername.set('citizen', citizenId);
    this.usersByPhone.set('+919900000301', citizenId);
    this.usersByEmail.set('citizen@roadsafety.local', citizenId);

    const silkBoardCenter = getGridCenter(this.gridZones[0]!.gridId);
    const hebbalCenter = getGridCenter(this.gridZones[1]!.gridId);
    const marathahalliCenter = getGridCenter(this.gridZones[3]!.gridId);

    const demoResponders: Array<{
      id: string;
      username: string;
      role: 'AMBULANCE' | 'PROFESSIONAL';
      name: string;
      phone: string;
      password: string;
      vehicleNumber: string | null;
      licenseOrCertId: string;
      location: Coordinates;
    }> = [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
        username: 'ambulance1',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1081 (Silk Board)',
        phone: '+919900000101',
        password: 'Amb1@Rescue26',
        vehicleNumber: 'KA-01-G-1081',
        licenseOrCertId: 'AMB-KA-1081',
        location: silkBoardCenter,
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
        username: 'ambulance2',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1082 (Silk Board)',
        phone: '+919900000102',
        password: 'Amb2@Rescue26',
        vehicleNumber: 'KA-01-G-1082',
        licenseOrCertId: 'AMB-KA-1082',
        location: {
          latitude: silkBoardCenter.latitude + 0.0008,
          longitude: silkBoardCenter.longitude + 0.0008,
        },
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
        username: 'ambulance3',
        role: 'AMBULANCE',
        name: 'KA-04-EM-1083 (Hebbal)',
        phone: '+919900000103',
        password: 'Amb3@Rescue26',
        vehicleNumber: 'KA-04-G-1083',
        licenseOrCertId: 'AMB-KA-1083',
        location: hebbalCenter,
      },
      {
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
        username: 'doctor',
        role: 'PROFESSIONAL',
        name: 'Dr. Ananya Rao (Trauma)',
        phone: '+919900000201',
        password: 'Doctor@Care26!',
        vehicleNumber: null,
        licenseOrCertId: 'KMC-98765',
        location: marathahalliCenter,
      },
    ];

    for (const r of demoResponders) {
      this.users.set(r.id, {
        id: r.id,
        username: r.username,
        role: r.role,
        name: r.name,
        phone: r.phone,
        email: null,
        needsRoleSelection: false,
        passwordHash: bcrypt.hashSync(r.password, 8),
        isVerified: true,
        consentLocationShare: true,
        createdAt: now,
      });
      this.usersByUsername.set(r.username, r.id);
      this.usersByPhone.set(r.phone, r.id);
      this.seededResponderIds.add(r.id);
      this.responders.set(r.id, {
        userId: r.id,
        responderType: r.role,
        vehicleNumber: r.vehicleNumber,
        licenseOrCertId: r.licenseOrCertId,
        medicalSpecialty: r.role === 'PROFESSIONAL' ? 'SURGEON' : null,
        licenseDocumentName: r.role === 'PROFESSIONAL' ? 'KMC-98765-verified.pdf' : null,
        licenseReviewStatus: 'VERIFIED',
        licenseRejectionReason: null,
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: r.location,
        currentGridId: getGridId(r.location),
        lastSeenAt: now,
      });
    }
  }

  private async withIncidentLock<T>(
    incidentId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const prev = this.incidentLocks.get(incidentId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.incidentLocks.set(incidentId, next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async createUser(input: {
    username?: string;
    role: UserRole;
    name: string;
    phone: string;
    email?: string;
    googleSub?: string;
    needsRoleSelection?: boolean;
    passwordHash: string;
    responderType?: ResponderType;
    vehicleNumber?: string;
    licenseOrCertId?: string;
    medicalSpecialty?: MedicalSpecialty;
    licenseDocumentName?: string;
    licenseReviewStatus?: LicenseReviewStatus;
    verificationStatus?: VerificationStatus;
  }): Promise<{ user: StoredUser; responder: StoredResponderProfile | null }> {
    const id = crypto.randomUUID();
    const now = new Date();
    const baseUsername =
      input.username?.trim().toLowerCase() ??
      (input.email ? input.email.split('@')[0]!.toLowerCase() : `user_${id.slice(0, 6)}`);
    const user: StoredUser = {
      id,
      username: baseUsername,
      role: input.role,
      name: input.name,
      phone: input.phone,
      email: input.email ?? null,
      googleSub: input.googleSub ?? null,
      needsRoleSelection: input.needsRoleSelection ?? false,
      passwordHash: input.passwordHash,
      isVerified: input.verificationStatus === 'VERIFIED',
      consentLocationShare: true,
      createdAt: now,
    };
    this.users.set(id, user);
    this.usersByUsername.set(baseUsername, id);
    this.usersByPhone.set(input.phone, id);
    if (input.email) this.usersByEmail.set(input.email.toLowerCase(), id);
    if (input.googleSub) this.usersByGoogleSub.set(input.googleSub, id);

    let responder: StoredResponderProfile | null = null;
    if (input.role === 'AMBULANCE' || input.role === 'PROFESSIONAL') {
      responder = {
        userId: id,
        responderType: input.responderType ?? input.role,
        vehicleNumber: input.vehicleNumber ?? null,
        licenseOrCertId: input.licenseOrCertId ?? 'PENDING-ID',
        medicalSpecialty: input.medicalSpecialty ?? null,
        licenseDocumentName: input.licenseDocumentName ?? null,
        licenseReviewStatus:
          input.licenseReviewStatus ??
          (input.role === 'PROFESSIONAL' ? 'PENDING' : 'VERIFIED'),
        licenseRejectionReason: null,
        verificationStatus: input.verificationStatus ?? 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: null,
        currentGridId: null,
        lastSeenAt: now,
      };
      this.responders.set(id, responder);
    }

    return { user, responder };
  }

  async findUserByUsername(username: string) {
    const id = this.usersByUsername.get(username.trim().toLowerCase());
    if (!id) return null;
    return this.findUserById(id);
  }

  async findUserByPhone(phone: string) {
    const id = this.usersByPhone.get(phone);
    if (!id) return null;
    return this.findUserById(id);
  }

  async findUserByEmail(email: string) {
    const id = this.usersByEmail.get(email.toLowerCase());
    if (!id) return null;
    return this.findUserById(id);
  }

  async findUserByGoogleSub(googleSub: string) {
    const id = this.usersByGoogleSub.get(googleSub);
    if (!id) return null;
    return this.findUserById(id);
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
    const found = await this.findUserById(params.userId);
    if (!found) return null;
    const { user } = found;
    user.role = params.role;
    user.needsRoleSelection = false;
    if (params.phone && params.phone !== user.phone) {
      this.usersByPhone.delete(user.phone);
      user.phone = params.phone;
      this.usersByPhone.set(params.phone, user.id);
    }

    let responder: StoredResponderProfile | null = null;
    if (params.role === 'AMBULANCE' || params.role === 'PROFESSIONAL') {
      const defaultLoc = getGridCenter(this.gridZones[0]!.gridId);
      const isPro = params.role === 'PROFESSIONAL';
      const rejected =
        isPro &&
        (params.licenseOrCertId?.toUpperCase().includes('INVALID') ?? false);
      responder = {
        userId: user.id,
        responderType: params.role,
        vehicleNumber: params.vehicleNumber ?? null,
        licenseOrCertId: params.licenseOrCertId ?? 'VERIFIED-DEMO',
        medicalSpecialty: params.medicalSpecialty ?? (isPro ? 'PRIMARY_DOCTOR' : null),
        licenseDocumentName: params.licenseDocumentName ?? null,
        licenseReviewStatus: isPro
          ? rejected
            ? 'REJECTED'
            : 'VERIFIED'
          : 'VERIFIED',
        licenseRejectionReason: rejected
          ? 'License ID does not match the selected medical practitioner role. Please update your role or upload a valid license.'
          : null,
        verificationStatus: rejected ? 'PENDING' : 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: defaultLoc,
        currentGridId: getGridId(defaultLoc),
        lastSeenAt: new Date(),
      };
      this.responders.set(user.id, responder);
    }

    return { user, responder };
  }

  async updatePractitionerLicense(params: {
    userId: string;
    medicalSpecialty: MedicalSpecialty;
    licenseOrCertId: string;
    licenseDocumentName: string;
  }) {
    const responder = this.responders.get(params.userId);
    if (!responder) return null;
    const isRejected =
      params.licenseOrCertId.toUpperCase().includes('INVALID') ||
      params.licenseDocumentName.toLowerCase().includes('invalid');

    responder.medicalSpecialty = params.medicalSpecialty;
    responder.licenseOrCertId = params.licenseOrCertId;
    responder.licenseDocumentName = params.licenseDocumentName;
    responder.licenseReviewStatus = isRejected ? 'REJECTED' : 'VERIFIED';
    responder.licenseRejectionReason = isRejected
      ? 'Uploaded license does not match the selected practitioner role. Please switch role or upload a valid certificate.'
      : null;
    responder.verificationStatus = isRejected ? 'PENDING' : 'VERIFIED';
    return responder;
  }

  async reviewPractitionerLicense(params: {
    userId: string;
    approved: boolean;
    reason?: string;
  }) {
    const responder = this.responders.get(params.userId);
    if (!responder) return null;
    responder.licenseReviewStatus = params.approved ? 'VERIFIED' : 'REJECTED';
    responder.licenseRejectionReason = params.approved
      ? null
      : (params.reason ??
        'License verification failed for the selected role. Please update your role or re-upload.');
    responder.verificationStatus = params.approved ? 'VERIFIED' : 'SUSPENDED';
    return responder;
  }

  async listResponderHistory(responderId: string) {
    return this.assignments
      .filter((a) => a.responderId === responderId)
      .map((assignment) => ({
        assignment,
        incident: this.incidents.get(assignment.incidentId)!,
      }))
      .filter((entry) => Boolean(entry.incident))
      .sort(
        (a, b) =>
          b.assignment.acceptedAt.getTime() - a.assignment.acceptedAt.getTime(),
      );
  }

  async listCitizenIncidents(userId: string) {
    return Array.from(this.incidents.values())
      .filter((i) => i.bystanderUserId === userId)
      .sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime());
  }

  async listOpenAlertingIncidents() {
    return Array.from(this.incidents.values())
      .filter((i) => i.status === 'ALERTING' || i.status === 'DISPATCHED')
      .sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime());
  }

  async findUserById(id: string) {
    const user = this.users.get(id);
    if (!user) return null;
    return {
      user,
      responder: this.responders.get(id) ?? null,
    };
  }

  async listAllocatableResponders(): Promise<AllocatableResponder[]> {
    const now = new Date();
    return Array.from(this.responders.values()).map((r) => ({
      userId: r.userId,
      responderType: r.responderType,
      verificationStatus: r.verificationStatus,
      operationalStatus: r.operationalStatus,
      currentLocation: r.currentLocation,
      currentGridId: r.currentGridId,
      lastSeenAt:
        this.seededResponderIds.has(r.userId) &&
        r.operationalStatus === 'AVAILABLE'
          ? now
          : r.lastSeenAt,
    }));
  }

  async listAllResponders() {
    const result: Array<{ user: StoredUser; responder: StoredResponderProfile }> = [];
    for (const responder of this.responders.values()) {
      const user = this.users.get(responder.userId);
      if (user) result.push({ user, responder });
    }
    return result;
  }

  async updateResponderLocation(params: {
    userId: string;
    location: Coordinates;
    gridId: string;
    now: Date;
  }) {
    const responder = this.responders.get(params.userId);
    if (!responder) return null;

    responder.currentLocation = params.location;
    responder.currentGridId = params.gridId;
    responder.lastSeenAt = params.now;

    const active = this.assignments.find(
      (a) => a.responderId === params.userId && a.status === 'ACTIVE',
    );
    return {
      responder,
      activeIncidentId: active?.incidentId ?? null,
    };
  }

  async updateResponderStatus(params: {
    userId: string;
    operationalStatus: OperationalStatus;
  }) {
    const responder = this.responders.get(params.userId);
    if (!responder) return null;
    responder.operationalStatus = params.operationalStatus;
    return responder;
  }

  async hasActiveAssignment(responderId: string): Promise<boolean> {
    return this.assignments.some(
      (a) => a.responderId === responderId && a.status === 'ACTIVE',
    );
  }

  async markStaleRespondersOffline(
    now: Date,
    thresholdMs: number,
  ): Promise<string[]> {
    const marked: string[] = [];
    for (const r of this.responders.values()) {
      if (this.seededResponderIds.has(r.userId)) continue;
      if (
        r.operationalStatus !== 'OFFLINE' &&
        isHeartbeatStale(r.lastSeenAt, now, thresholdMs)
      ) {
        r.operationalStatus = 'OFFLINE';
        marked.push(r.userId);
      }
    }
    return marked;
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
    const incident: StoredIncident = {
      id: crypto.randomUUID(),
      bystanderUserId: input.bystanderUserId,
      bystanderSessionHash: null,
      bystanderPhoneTemp: input.bystanderPhoneTemp,
      location: input.location,
      gridId: input.gridId,
      status: 'ALERTING',
      severityEstimate: input.severityEstimate,
      optionalDetails: input.optionalDetails,
      assignedAmbulanceId: null,
      version: 1,
      reportedAt: input.now,
      dispatchedAt: null,
      arrivedAt: null,
      resolvedAt: null,
    };
    this.incidents.set(incident.id, incident);
    return incident;
  }

  async patchIncident(params: {
    incidentId: string;
    severityEstimate?: SeverityEstimate;
    optionalDetails?: OptionalIncidentDetails;
    bystanderPhoneTemp?: string;
  }) {
    const incident = this.incidents.get(params.incidentId);
    if (!incident) return null;
    if (params.severityEstimate !== undefined) {
      incident.severityEstimate = params.severityEstimate;
    }
    if (params.optionalDetails !== undefined) {
      incident.optionalDetails = {
        ...(incident.optionalDetails ?? {}),
        ...params.optionalDetails,
      };
    }
    if (params.bystanderPhoneTemp !== undefined) {
      incident.bystanderPhoneTemp = params.bystanderPhoneTemp;
    }
    incident.version += 1;
    return incident;
  }

  async getIncidentWithDetails(incidentId: string) {
    const incident = this.incidents.get(incidentId);
    if (!incident) return null;

    const assignments = this.assignments
      .filter((a) => a.incidentId === incidentId && a.status === 'ACTIVE')
      .map((assignment) => {
        const user = this.users.get(assignment.responderId)!;
        const responder = this.responders.get(assignment.responderId)!;
        return { assignment, user, responder };
      });

    const media = Array.from(this.media.values()).filter(
      (m) => m.incidentId === incidentId,
    );

    return { incident, assignments, media };
  }

  async acceptIncidentAtomic(params: {
    incidentId: string;
    responderId: string;
    maxProfessionalsPerIncident: number;
    now: Date;
  }) {
    return this.withIncidentLock(params.incidentId, async () => {
      const incident = this.incidents.get(params.incidentId);
      if (!incident) {
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Incident not found' };
      }

      const responder = this.responders.get(params.responderId);
      if (!responder) {
        return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Responder profile not found' };
      }

      if (responder.verificationStatus !== 'VERIFIED') {
        return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Responder is not verified' };
      }

      if (isTerminalIncidentStatus(incident.status)) {
        return {
          ok: false as const,
          code: 'INVALID_STATE' as const,
          message: `Cannot accept incident in ${incident.status} state`,
        };
      }

      const alreadyAssigned = this.assignments.some(
        (a) =>
          a.incidentId === params.incidentId &&
          a.responderId === params.responderId &&
          a.status === 'ACTIVE',
      );
      if (alreadyAssigned) {
        return {
          ok: false as const,
          code: 'CONFLICT' as const,
          message: 'Responder already assigned to this incident',
        };
      }

      if (responder.responderType === 'AMBULANCE') {
        if (incident.status !== 'ALERTING' || incident.assignedAmbulanceId !== null) {
          return {
            ok: false as const,
            code: 'CONFLICT' as const,
            message: 'Incident already claimed by another ambulance',
          };
        }

        const assignment: StoredAssignment = {
          id: crypto.randomUUID(),
          incidentId: params.incidentId,
          responderId: params.responderId,
          assignmentRole: 'PRIMARY_AMBULANCE',
          status: 'ACTIVE',
          acceptedAt: params.now,
        };
        this.assignments.push(assignment);

        incident.status = 'DISPATCHED';
        incident.assignedAmbulanceId = params.responderId;
        incident.dispatchedAt = params.now;
        incident.version += 1;

        responder.operationalStatus = 'DISPATCHED';

        return { ok: true as const, incident, assignment, responder };
      }

      // PROFESSIONAL
      const activePros = this.assignments.filter(
        (a) =>
          a.incidentId === params.incidentId &&
          a.assignmentRole === 'FIRST_RESPONDER_PRO' &&
          a.status === 'ACTIVE',
      ).length;

      if (activePros >= params.maxProfessionalsPerIncident) {
        return {
          ok: false as const,
          code: 'CONFLICT' as const,
          message: 'Maximum first-responder professionals already assigned',
        };
      }

      const assignment: StoredAssignment = {
        id: crypto.randomUUID(),
        incidentId: params.incidentId,
        responderId: params.responderId,
        assignmentRole: 'FIRST_RESPONDER_PRO',
        status: 'ACTIVE',
        acceptedAt: params.now,
      };
      this.assignments.push(assignment);
      responder.operationalStatus = 'DISPATCHED';

      return { ok: true as const, incident, assignment, responder };
    });
  }

  async transitionIncidentStatus(params: {
    incidentId: string;
    nextStatus: IncidentStatus;
    expectedVersion?: number;
    now: Date;
  }) {
    return this.withIncidentLock(params.incidentId, async () => {
      const incident = this.incidents.get(params.incidentId);
      if (!incident) {
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Incident not found' };
      }

      if (
        params.expectedVersion !== undefined &&
        incident.version !== params.expectedVersion
      ) {
        return {
          ok: false as const,
          code: 'STALE_VERSION' as const,
          message: `Expected version ${params.expectedVersion}, actual ${incident.version}`,
        };
      }

      const result = transitionIncident(incident.status, params.nextStatus);
      if (!result.ok || !result.nextStatus) {
        return {
          ok: false as const,
          code: 'INVALID_STATE_TRANSITION' as const,
          message: result.error ?? 'Invalid transition',
        };
      }

      const nextStatus = result.nextStatus;
      incident.status = nextStatus;
      incident.version += 1;
      if (nextStatus === 'ARRIVED_ON_SCENE' && !incident.arrivedAt) {
        incident.arrivedAt = params.now;
      }
      if (isTerminalIncidentStatus(nextStatus)) {
        incident.resolvedAt = params.now;
      }

      const updatedResponderIds: string[] = [];
      for (const a of this.assignments) {
        if (a.incidentId !== params.incidentId || a.status !== 'ACTIVE') continue;
        const responder = this.responders.get(a.responderId);
        if (!responder) continue;

        responder.operationalStatus = mapIncidentStatusToResponderStatus(
          nextStatus,
          responder.operationalStatus === 'AVAILABLE' ? 'AVAILABLE' : 'RETURNING',
        );
        updatedResponderIds.push(responder.userId);

        if (isTerminalIncidentStatus(nextStatus) || nextStatus === 'ALERTING') {
          a.status = nextStatus === 'RESOLVED' ? 'COMPLETED' : 'CANCELLED';
        }
      }

      if (nextStatus === 'ALERTING') {
        incident.assignedAmbulanceId = null;
      }

      return { ok: true as const, incident, updatedResponderIds };
    });
  }

  async createMediaRecord(input: {
    incidentId: string;
    storageKey: string;
    mediaType: MediaType;
    mimeType: string;
    sizeBytes: number;
  }): Promise<StoredMedia> {
    const record: StoredMedia = {
      id: crypto.randomUUID(),
      incidentId: input.incidentId,
      storageKey: input.storageKey,
      mediaType: input.mediaType,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploadStatus: 'PENDING',
      createdAt: new Date(),
    };
    this.media.set(record.id, record);
    return record;
  }

  async confirmMediaUpload(params: {
    incidentId: string;
    mediaId: string;
    uploadStatus: 'UPLOADED' | 'FAILED';
  }) {
    const record = this.media.get(params.mediaId);
    if (!record || record.incidentId !== params.incidentId) return null;
    record.uploadStatus = params.uploadStatus;
    return record;
  }

  async listGridZones(): Promise<GridZoneConfig[]> {
    return this.gridZones;
  }

  async appendAuditLog(entry: AuditLogInput): Promise<void> {
    this.auditLogs.push({
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date(),
    });
  }

  async listAuditLogs() {
    return [...this.auditLogs];
  }
}
