import type { KeyBackupPhase, KeyBackupState } from './types.ts';

/**
 * Pure state handling for Matrix key backup uploads.
 *
 * `KeyBackupStatus(true)` only means that upload is enabled. It does not prove
 * that the queued room keys reached the server. A confirmed state therefore
 * requires the SDK's `KeyBackupSessionsRemaining(0)` event as well as an active,
 * trusted backup.
 */
export type KeyBackupEvent =
  | { type: 'status'; enabled: boolean }
  | { type: 'sessionsRemaining'; remaining: number }
  | { type: 'failed'; errCode: string };

export function buildKeyBackupState(snapshot: {
  crossSigningReady: boolean;
  secretStorageReady: boolean;
  backupVersion: string | null;
  backupTrusted: boolean;
  checked?: boolean;
}): KeyBackupState {
  return {
    crossSigningReady: snapshot.crossSigningReady,
    secretStorageReady: snapshot.secretStorageReady,
    backupVersion: snapshot.backupVersion,
    backupTrusted: snapshot.backupTrusted,
    backupEnabled: Boolean(snapshot.backupVersion),
    backupChecked: snapshot.checked ?? true,
    pendingKeysCount: null,
    backupError: null,
  };
}

export function deriveKeyBackupPhase(state: KeyBackupState): KeyBackupPhase {
  if (state.backupError) return 'failed';
  if (!state.backupChecked) return 'unknown';
  if (!state.backupEnabled) {
    return state.backupVersion ? 'unknown' : 'not_configured';
  }
  if (!state.backupVersion || !state.backupTrusted) return 'unknown';
  if (state.pendingKeysCount === null || state.pendingKeysCount > 0) return 'pending';
  if (state.pendingKeysCount === 0) return 'confirmed';
  return 'unknown';
}

export function reduceKeyBackupEvent(
  state: KeyBackupState,
  event: KeyBackupEvent,
): KeyBackupState {
  switch (event.type) {
    case 'status':
      if (event.enabled) {
        return {
          ...state,
          backupEnabled: true,
          backupChecked: true,
          // Re-enabling is a new attempt; a later queue event will confirm it.
          backupError: null,
        };
      }
      return {
        ...state,
        backupEnabled: false,
        backupChecked: true,
        backupVersion: null,
        pendingKeysCount: null,
        // Keep an explicit failure visible when the SDK disables the backup.
      };
    case 'sessionsRemaining': {
      const remaining = Number.isFinite(event.remaining)
        ? Math.max(0, Math.floor(event.remaining))
        : null;
      return {
        ...state,
        // A new queue progress event supersedes the previous attempt's error.
        backupError: null,
        backupChecked: true,
        pendingKeysCount: remaining,
      };
    }
    case 'failed':
      return {
        ...state,
        backupChecked: true,
        backupError: event.errCode || 'UNKNOWN_ERROR',
      };
  }
}

/**
 * Merge a fresh server/SDK snapshot with event-derived progress.
 * A snapshot cannot know the queue count and must not erase a confirmed or
 * failed state merely because a refresh happened.
 */
export function reconcileKeyBackupState(
  next: KeyBackupState,
  previous: KeyBackupState,
): KeyBackupState {
  if (next.backupVersion && previous.backupVersion === next.backupVersion) {
    return {
      ...next,
      pendingKeysCount: previous.pendingKeysCount,
      backupError: previous.backupError,
    };
  }
  if (!next.backupVersion && previous.backupError) {
    return { ...next, backupError: previous.backupError };
  }
  return next;
}

export function keyBackupPhaseLabel(state: KeyBackupState): string {
  switch (deriveKeyBackupPhase(state)) {
    case 'not_configured':
      return 'Non configurée';
    case 'pending':
      return state.pendingKeysCount === null || state.pendingKeysCount === 0
        ? 'En cours de confirmation'
        : `En cours — ${state.pendingKeysCount} clé(s) restante(s)`;
    case 'confirmed':
      return 'Confirmée';
    case 'failed':
      return 'En échec';
    case 'unknown':
      return 'État inconnu';
  }
}

export function keyBackupErrorMessage(state: KeyBackupState): string | null {
  if (!state.backupError) return null;
  if (state.backupError === 'M_NOT_FOUND' || state.backupError === 'M_WRONG_ROOM_KEYS_VERSION') {
    return 'La sauvegarde serveur a changé ou est introuvable. Actualisez l’état ou restaurez vos clés.';
  }
  return `La sauvegarde des clés a échoué (${state.backupError}). Réessayez ou vérifiez la connexion.`;
}
