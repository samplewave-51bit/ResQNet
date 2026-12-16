import type {
  AllocatableResponder,
  AssignmentRole,
  AssignmentStatus,
  Coordinates,
  GridZoneConfig,
  IncidentMedia,
  IncidentStatus,
  MediaType,
  OperationalStatus,
  OptionalIncidentDetails,
  ResponderType,
  SeverityEstimate,
  UploadStatus,
  UserRole,
  VerificationStatus,
} from '@samplewave-51bit/dispatch-core';

export type MedicalSpecialty =
  | 'PRIMARY_DOCTOR'
  | 'PHYSICIAN'
  | 'NURSE'
  | 'SURGEON';

export type LicenseReviewStatus =
  | 'UNSUBMITTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED';

export interface StoredUser {
  id: string;
  username: string;
  role: UserRole;
  name: string;
  phone: string;
  email: string | null;
  googleSub?: string | null;
  needsRoleSelection?: boolean;
  passwordHash: string;
  isVerified: boolean;
  consentLocationShare: boolean;
  createdAt: Date;
}

export interface StoredResponderProfile {
  userId: string;
  responderType: ResponderType;
  vehicleNumber: string | null;
  licenseOrCertId: string;
  medicalSpecialty?: MedicalSpecialty | null;
  licenseDocumentName?: string | null;
  licenseReviewStatus?: LicenseReviewStatus;
  licenseRejectionReason?: string | null;
  verificationStatus: VerificationStatus;
  operationalStatus: OperationalStatus;
  currentLocation: Coordinates | null;
  currentGridId: string | null;
  lastSeenAt: Date;
}

export interface StoredIncident {
  id: string;
  bystanderUserId: string | null;
  bystanderSessionHash: string | null;
  bystanderPhoneTemp: string | null;
  location: Coordinates;
  gridId: string;
  status: IncidentStatus;
  severityEstimate: SeverityEstimate;
  optionalDetails: OptionalIncidentDetails | null;
  assignedAmbulanceId: string | null;
  version: number;
  reportedAt: Date;
  dispatchedAt: Date | null;
  arrivedAt: Date | null;
  resolvedAt: Date | null;
}

export interface StoredAssignment {
  id: string;
  incidentId: string;
  responderId: string;
  assignmentRole: AssignmentRole;
  status: AssignmentStatus;
  acceptedAt: Date;
}

export interface StoredMedia {
  id: string;
  incidentId: string;
  storageKey: string;
  mediaType: MediaType;
  mimeType: string;
  sizeBytes: number;
  uploadStatus: UploadStatus;
  createdAt: Date;
}

export interface AuditLogInput {
  actorId: string | null;
  actorRole: UserRole | 'GUEST' | 'SYSTEM';
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

export interface DispatchStore {
  createUser(input: {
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
  }): Promise<{ user: StoredUser; responder: StoredResponderProfile | null }>;

  findUserByUsername(username: string): Promise<{
    user: StoredUser;
    responder: StoredResponderProfile | null;
  } | null>;

  findUserByPhone(phone: string): Promise<{
    user: StoredUser;
    responder: StoredResponderProfile | null;
  } | null>;

  findUserByEmail(email: string): Promise<{
    user: StoredUser;
    responder: StoredResponderProfile | null;
  } | null>;

  findUserByGoogleSub(googleSub: string): Promise<{
    user: StoredUser;
    responder: StoredResponderProfile | null;
  } | null>;

  completeOnboarding(params: {
    userId: string;
    role: UserRole;
    phone?: string;
    vehicleNumber?: string;
    licenseOrCertId?: string;
    medicalSpecialty?: MedicalSpecialty;
    licenseDocumentName?: string;
  }): Promise<{ user: StoredUser; responder: StoredResponderProfile | null } | null>;

  updatePractitionerLicense(params: {
    userId: string;
    medicalSpecialty: MedicalSpecialty;
    licenseOrCertId: string;
    licenseDocumentName: string;
  }): Promise<StoredResponderProfile | null>;

  reviewPractitionerLicense(params: {
    userId: string;
    approved: boolean;
    reason?: string;
  }): Promise<StoredResponderProfile | null>;

  listResponderHistory(responderId: string): Promise<
    Array<{
      assignment: StoredAssignment;
      incident: StoredIncident;
    }>
  >;

  listCitizenIncidents(userId: string): Promise<StoredIncident[]>;

  listOpenAlertingIncidents(): Promise<StoredIncident[]>;

  findUserById(id: string): Promise<{
    user: StoredUser;
    responder: StoredResponderProfile | null;
  } | null>;

  listAllocatableResponders(): Promise<AllocatableResponder[]>;
  listAllResponders(): Promise<
    Array<{ user: StoredUser; responder: StoredResponderProfile }>
  >;

  updateResponderLocation(params: {
    userId: string;
    location: Coordinates;
    gridId: string;
    now: Date;
  }): Promise<{
    responder: StoredResponderProfile;
    activeIncidentId: string | null;
  } | null>;

  updateResponderStatus(params: {
    userId: string;
    operationalStatus: OperationalStatus;
  }): Promise<StoredResponderProfile | null>;

  hasActiveAssignment(responderId: string): Promise<boolean>;

  markStaleRespondersOffline(
    now: Date,
    thresholdMs: number,
  ): Promise<string[]>;

  createIncident(input: {
    bystanderUserId: string | null;
    bystanderPhoneTemp: string | null;
    location: Coordinates;
    gridId: string;
    severityEstimate: SeverityEstimate;
    optionalDetails: OptionalIncidentDetails | null;
    now: Date;
  }): Promise<StoredIncident>;

  patchIncident(params: {
    incidentId: string;
    severityEstimate?: SeverityEstimate;
    optionalDetails?: OptionalIncidentDetails;
    bystanderPhoneTemp?: string;
  }): Promise<StoredIncident | null>;

  getIncidentWithDetails(incidentId: string): Promise<{
    incident: StoredIncident;
    assignments: Array<{
      assignment: StoredAssignment;
      user: StoredUser;
      responder: StoredResponderProfile;
    }>;
    media: StoredMedia[];
  } | null>;

  acceptIncidentAtomic(params: {
    incidentId: string;
    responderId: string;
    maxProfessionalsPerIncident: number;
    now: Date;
  }): Promise<
    | {
        ok: true;
        incident: StoredIncident;
        assignment: StoredAssignment;
        responder: StoredResponderProfile;
      }
    | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT' | 'INVALID_STATE'; message: string }
  >;

  transitionIncidentStatus(params: {
    incidentId: string;
    nextStatus: IncidentStatus;
    expectedVersion?: number;
    now: Date;
  }): Promise<
    | {
        ok: true;
        incident: StoredIncident;
        updatedResponderIds: string[];
      }
    | {
        ok: false;
        code: 'NOT_FOUND' | 'STALE_VERSION' | 'INVALID_STATE_TRANSITION';
        message: string;
      }
  >;

  createMediaRecord(input: {
    incidentId: string;
    storageKey: string;
    mediaType: MediaType;
    mimeType: string;
    sizeBytes: number;
  }): Promise<StoredMedia>;

  confirmMediaUpload(params: {
    incidentId: string;
    mediaId: string;
    uploadStatus: 'UPLOADED' | 'FAILED';
  }): Promise<StoredMedia | null>;

  listGridZones(): Promise<GridZoneConfig[]>;

  appendAuditLog(entry: AuditLogInput): Promise<void>;
  listAuditLogs(): Promise<Array<AuditLogInput & { id: string; createdAt: Date }>>;
}

export type MediaDto = IncidentMedia;
