import { env } from '../config/env.ts';
import { AppError, isApiErrorPayload, normalizeError } from '../lib/errors.ts';
import type {
  AuditLogItem,
  AuthMeResponse,
  DevicesListResponse,
  FamilySettings,
  InvitationCreatedResponse,
  InvitationItem,
  InvitationValidateResponse,
  InviteRole,
  LivenessResponse,
  LoginResponse,
  MemberSummary,
  MessageResponse,
  MfaEnableResponse,
  MfaSetupResponse,
  PasswordResetIssuedResponse,
  PermissionsMatrixResponse,
  PrivacyPreferences,
  ReadinessResponse,
  Role,
} from '../types/api.ts';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  formData?: FormData;
  token?: string | null;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Statuses whose valid JSON body should be returned to the caller. */
  acceptedStatuses?: number[];
}

export type UnauthorizedHandler = () => void | Promise<void>;

let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

/** Run the same session cleanup for both the main API and module API clients. */
export async function notifyUnauthorized(): Promise<void> {
  const handler = unauthorizedHandler;
  if (!handler) return;
  try {
    await handler();
  } catch (error) {
    // Preserve the original HTTP error; cleanup failures remain visible in logs.
    console.warn('Le nettoyage de session après 401 a échoué.', error);
  }
}

const DEFAULT_TIMEOUT_MS = 8000;

function buildUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${env.apiBaseUrl}${normalizedPath}`;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  const forwardAbort = () => controller.abort();
  if (options.signal) {
    options.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...options.headers,
    };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (options.body !== undefined && !options.formData) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(buildUrl(path), {
      method: options.method ?? 'GET',
      headers,
      body: options.formData
        ? options.formData
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const payload: unknown = isJson ? await response.json() : null;

    if (!response.ok && !options.acceptedStatuses?.includes(response.status)) {
      if (response.status === 401 && options.token) {
        await notifyUnauthorized();
      }
      if (isApiErrorPayload(payload)) {
        throw new AppError({
          code: payload.error.code,
          message: payload.error.message,
          status: response.status,
          requestId: payload.error.request_id,
          retryable: response.status >= 500 || response.status === 429,
        });
      }
      throw new AppError({
        code: `HTTP_${response.status}`,
        message:
          response.status === 503
            ? 'Le serveur ou l’une de ses dépendances n’est pas disponible actuellement.'
            : `Le serveur a répondu avec le code HTTP ${response.status}.`,
        status: response.status,
        retryable: response.status >= 500,
      });
    }

    if (!isJson || payload === null) {
      throw new AppError({
        code: 'INVALID_RESPONSE',
        message: 'Le serveur API n’a pas renvoyé une réponse JSON valide.',
        retryable: false,
      });
    }

    return payload as T;
  } catch (err) {
    throw normalizeError(err);
  } finally {
    window.clearTimeout(timeoutId);
    if (options.signal) {
      options.signal.removeEventListener('abort', forwardAbort);
    }
  }
}

export const lienorApi = {
  getLiveness: (signal?: AbortSignal) => apiRequest<LivenessResponse>('/health', { signal }),
  getReadiness: (signal?: AbortSignal) =>
    apiRequest<ReadinessResponse>('/api/v1/health', { signal, acceptedStatuses: [503] }),

  // Auth
  login: (body: { username: string; password: string; device_name: string }) =>
    apiRequest<LoginResponse>('/api/v1/auth/login', { method: 'POST', body }),
  verifyMfa: (body: { challenge_token: string; code: string; device_name: string }) =>
    apiRequest<LoginResponse>('/api/v1/auth/mfa/verify', { method: 'POST', body }),
  registerByInvitation: (body: {
    invitation_token: string;
    username: string;
    first_name: string;
    last_name: string;
    password: string;
    device_name: string;
  }) => apiRequest<LoginResponse>('/api/v1/auth/register', { method: 'POST', body }),
  logout: (token: string) =>
    apiRequest<MessageResponse>('/api/v1/auth/logout', { method: 'POST', token }),
  me: (token: string) => apiRequest<AuthMeResponse>('/api/v1/auth/me', { token }),
  consumePasswordReset: (body: { reset_token: string; new_password: string }) =>
    apiRequest<MessageResponse>('/api/v1/auth/password-reset/consume', { method: 'POST', body }),
  setupMfa: (token: string) =>
    apiRequest<MfaSetupResponse>('/api/v1/auth/mfa/setup', { method: 'POST', token }),
  enableMfa: (token: string, code: string) =>
    apiRequest<MfaEnableResponse>('/api/v1/auth/mfa/enable', {
      method: 'POST',
      token,
      body: { code },
    }),
  disableMfa: (token: string, current_password: string) =>
    apiRequest<MessageResponse>('/api/v1/auth/mfa/disable', {
      method: 'POST',
      token,
      body: { current_password },
    }),

  // Invitations
  validateInvitation: (invitationToken: string) =>
    apiRequest<InvitationValidateResponse>('/api/v1/invitations/validate', {
      method: 'POST',
      body: { token: invitationToken },
    }),
  listInvitations: (token: string) =>
    apiRequest<InvitationItem[]>('/api/v1/invitations', { token }),
  createInvitation: (
    token: string,
    body: { recipient_label: string; intended_role: InviteRole; ttl_hours: number },
  ) =>
    apiRequest<InvitationCreatedResponse>('/api/v1/invitations', {
      method: 'POST',
      token,
      body,
    }),
  revokeInvitation: (token: string, invitationId: string) =>
    apiRequest<MessageResponse>(`/api/v1/invitations/${invitationId}/revoke`, {
      method: 'POST',
      token,
    }),

  // Profile
  updateProfile: (
    token: string,
    body: {
      first_name?: string;
      last_name?: string;
      display_name?: string;
      bio?: string;
      birth_date?: string | null;
      privacy_preferences?: PrivacyPreferences;
    },
  ) => apiRequest<MemberSummary>('/api/v1/profile/me', { method: 'PATCH', token, body }),
  uploadAvatar: (token: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<MemberSummary>('/api/v1/profile/me/avatar', {
      method: 'POST',
      token,
      formData,
    });
  },
  deleteAvatar: (token: string) =>
    apiRequest<MessageResponse>('/api/v1/profile/me/avatar', { method: 'DELETE', token }),

  // Devices
  listDevices: (token: string) => apiRequest<DevicesListResponse>('/api/v1/devices', { token }),
  revokeSession: (token: string, sessionId: string) =>
    apiRequest<MessageResponse>(`/api/v1/devices/sessions/${sessionId}/revoke`, {
      method: 'POST',
      token,
    }),
  revokeMatrixDevice: (token: string, deviceId: string) =>
    apiRequest<MessageResponse>(`/api/v1/devices/matrix/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
      token,
    }),
  revokeOtherDevices: (token: string) =>
    apiRequest<MessageResponse>('/api/v1/devices/revoke-all-others', { method: 'POST', token }),

  // Admin
  adminListMembers: (token: string) =>
    apiRequest<MemberSummary[]>('/api/v1/admin/members', { token }),
  adminUpdateRole: (token: string, memberId: string, role: Role) =>
    apiRequest<MemberSummary>(`/api/v1/admin/members/${memberId}/role`, {
      method: 'PATCH',
      token,
      body: { role },
    }),
  adminSuspendMember: (token: string, memberId: string) =>
    apiRequest<MemberSummary>(`/api/v1/admin/members/${memberId}/suspend`, {
      method: 'POST',
      token,
    }),
  adminReactivateMember: (token: string, memberId: string) =>
    apiRequest<MemberSummary>(`/api/v1/admin/members/${memberId}/reactivate`, {
      method: 'POST',
      token,
    }),
  adminIssuePasswordReset: (token: string, memberId: string) =>
    apiRequest<PasswordResetIssuedResponse>(`/api/v1/admin/members/${memberId}/password-reset`, {
      method: 'POST',
      token,
    }),
  adminRetryMatrix: (token: string, memberId: string) =>
    apiRequest<MemberSummary>(`/api/v1/admin/members/${memberId}/matrix/retry`, {
      method: 'POST',
      token,
    }),
  adminListMemberDevices: (token: string, memberId: string) =>
    apiRequest<DevicesListResponse>(`/api/v1/admin/members/${memberId}/devices`, { token }),
  adminRevokeMemberDevices: (token: string, memberId: string) =>
    apiRequest<MessageResponse>(`/api/v1/admin/members/${memberId}/devices/revoke-all`, {
      method: 'POST',
      token,
    }),
  adminGetSettings: (token: string) =>
    apiRequest<FamilySettings>('/api/v1/admin/settings', { token }),
  adminUpdateSettings: (token: string, body: Partial<FamilySettings>) =>
    apiRequest<MessageResponse>('/api/v1/admin/settings', { method: 'PATCH', token, body }),
  adminGetPermissions: (token: string) =>
    apiRequest<PermissionsMatrixResponse>('/api/v1/admin/permissions', { token }),
  adminUpdatePermission: (
    token: string,
    body: { role: Role; module: string; action: string; allowed: boolean },
  ) =>
    apiRequest<MessageResponse>('/api/v1/admin/permissions', { method: 'PATCH', token, body }),
  adminListAudit: (token: string) => apiRequest<AuditLogItem[]>('/api/v1/admin/audit', { token }),
};
