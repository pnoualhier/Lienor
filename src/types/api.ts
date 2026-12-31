export type ServiceCheckStatus = 'ok' | 'degraded' | 'unreachable' | 'unknown';

export interface LivenessResponse {
  status: 'ok';
  service: string;
}

export interface ReadinessResponse {
  status: 'ok' | 'degraded';
  service: string;
  api_version: string;
  timestamp: string;
  checks: {
    database: {
      status: 'ok' | 'error';
      latency_ms: number | null;
    };
    matrix: {
      status: 'ok' | 'error' | 'unconfigured';
      latency_ms: number | null;
    };
  };
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    request_id?: string;
  };
}

export type ThemePreference = 'system' | 'light' | 'dark';

export interface BackendCheckState {
  status: ServiceCheckStatus;
  lastCheckedAt: string | null;
  data: ReadinessResponse | null;
  errorMessage: string | null;
  isChecking: boolean;
}

export type Role = 'owner' | 'admin' | 'member' | 'guest';
export type InviteRole = 'admin' | 'member' | 'guest';
export type MemberStatus = 'active' | 'suspended' | 'removed';
export type InvitationStatus = 'pending' | 'consumed' | 'revoked' | 'expired';

export interface PrivacyPreferences {
  show_birth_date: boolean;
  show_bio: boolean;
  visible_to_guests: boolean;
}

export interface MemberSummary {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  display_name: string;
  role: Role;
  status: MemberStatus;
  matrix_user_id: string | null;
  matrix_provision_status: string;
  matrix_provision_error: string | null;
  avatar_url: string | null;
  bio: string | null;
  birth_date: string | null;
  privacy_preferences: PrivacyPreferences;
  mfa_enabled: boolean;
  joined_at: string;
  suspended_at: string | null;
}

export interface LoginResponse {
  mfa_required: boolean;
  challenge_token: string | null;
  access_token: string | null;
  expires_at: string | null;
  member: MemberSummary | null;
  permissions: string[];
  matrix_warning: string | null;
}

export interface AuthMeResponse {
  member: MemberSummary;
  permissions: string[];
  session_id: string;
  session_expires_at: string;
}

export interface MfaSetupResponse {
  secret: string;
  otpauth_uri: string;
}

export interface MfaEnableResponse {
  enabled: boolean;
  recovery_codes: string[];
}

export interface InvitationValidateResponse {
  valid: boolean;
  intended_role: InviteRole;
  recipient_label: string;
  expires_at: string;
}

export interface InvitationItem {
  id: string;
  recipient_label: string;
  intended_role: InviteRole;
  status: InvitationStatus;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
  revoked_at: string | null;
  created_by_id: string;
  accepted_by_id: string | null;
}

export interface InvitationCreatedResponse {
  invitation: InvitationItem;
  invitation_token: string;
  invitation_url: string;
}

export interface SessionDeviceItem {
  id: string;
  device_name: string;
  user_agent_summary: string | null;
  matrix_device_id: string | null;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface MatrixDeviceItem {
  device_id: string;
  display_name: string | null;
  last_seen_ts: number | null;
  verification_state: 'client_managed';
}

export interface DevicesListResponse {
  sessions: SessionDeviceItem[];
  matrix_devices: MatrixDeviceItem[];
  matrix_available: boolean;
  matrix_note: string | null;
}

export interface PasswordResetIssuedResponse {
  member_id: string;
  reset_token: string;
  reset_url: string;
  expires_at: string;
}

export interface FamilySettings {
  family_name: string;
  default_invitation_ttl_hours: number;
  allow_guest_directory: boolean;
}

export interface PermissionsMatrixResponse {
  roles: Role[];
  catalog: Record<string, string[]>;
  matrix: Record<Role, Record<string, boolean>>;
}

export interface AuditLogItem {
  id: number;
  event_type: string;
  actor_id: string | null;
  target_member_id: string | null;
  target_invitation_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface MessageResponse {
  message: string;
}
