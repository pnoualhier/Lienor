import { describe, expect, test } from 'bun:test';
import {
  buildKeyBackupState,
  deriveKeyBackupPhase,
  keyBackupPhaseLabel,
  reconcileKeyBackupState,
  reduceKeyBackupEvent,
} from '../keyBackupState.ts';
import type { KeyBackupState } from '../types.ts';

function activeState(overrides: Partial<KeyBackupState> = {}): KeyBackupState {
  return {
    ...buildKeyBackupState({
      crossSigningReady: true,
      secretStorageReady: true,
      backupVersion: 'backup-v1',
      backupTrusted: true,
    }),
    ...overrides,
  };
}

describe('Matrix key backup asynchronous state', () => {
  test('an absent backup is not configured', () => {
    const state = buildKeyBackupState({
      crossSigningReady: false,
      secretStorageReady: false,
      backupVersion: null,
      backupTrusted: false,
    });
    expect(deriveKeyBackupPhase(state)).toBe('not_configured');
    expect(keyBackupPhaseLabel(state)).toBe('Non configurée');
  });

  test('an unchecked initial state is unknown rather than falsely unconfigured', () => {
    const state = buildKeyBackupState({
      crossSigningReady: false,
      secretStorageReady: false,
      backupVersion: null,
      backupTrusted: false,
      checked: false,
    });
    expect(deriveKeyBackupPhase(state)).toBe('unknown');
    expect(keyBackupPhaseLabel(state)).toBe('État inconnu');
  });

  test('an active trusted backup with an unknown queue is pending, never confirmed', () => {
    const state = activeState();
    expect(state.backupEnabled).toBe(true);
    expect(state.pendingKeysCount).toBeNull();
    expect(deriveKeyBackupPhase(state)).toBe('pending');
  });

  test('a positive remaining count keeps the upload pending', () => {
    const state = reduceKeyBackupEvent(activeState(), {
      type: 'sessionsRemaining',
      remaining: 5,
    });
    expect(state.pendingKeysCount).toBe(5);
    expect(deriveKeyBackupPhase(state)).toBe('pending');
    expect(keyBackupPhaseLabel(state)).toContain('5');
  });

  test('zero remaining keys confirms only an active trusted backup', () => {
    const state = reduceKeyBackupEvent(activeState(), {
      type: 'sessionsRemaining',
      remaining: 0,
    });
    expect(deriveKeyBackupPhase(state)).toBe('confirmed');
    expect(keyBackupPhaseLabel(state)).toBe('Confirmée');
  });

  test('an untrusted backup cannot be confirmed by a zero event', () => {
    const state = reduceKeyBackupEvent(activeState({ backupTrusted: false }), {
      type: 'sessionsRemaining',
      remaining: 0,
    });
    expect(deriveKeyBackupPhase(state)).toBe('unknown');
  });

  test('an explicit SDK failure survives a snapshot refresh', () => {
    const failed = reduceKeyBackupEvent(activeState(), {
      type: 'failed',
      errCode: 'M_WRONG_ROOM_KEYS_VERSION',
    });
    const refreshed = reconcileKeyBackupState(activeState(), failed);
    expect(refreshed.backupError).toBe('M_WRONG_ROOM_KEYS_VERSION');
    expect(deriveKeyBackupPhase(refreshed)).toBe('failed');
  });

  test('re-enabling starts a new attempt and clears the previous error', () => {
    const failed = reduceKeyBackupEvent(activeState(), {
      type: 'failed',
      errCode: 'M_NOT_FOUND',
    });
    const enabled = reduceKeyBackupEvent(failed, { type: 'status', enabled: true });
    expect(enabled.backupError).toBeNull();
    expect(deriveKeyBackupPhase(enabled)).toBe('pending');
  });

  test('disabling without an error is not configured, while failure remains visible', () => {
    const disabled = reduceKeyBackupEvent(activeState(), { type: 'status', enabled: false });
    expect(deriveKeyBackupPhase(disabled)).toBe('not_configured');

    const failed = reduceKeyBackupEvent(activeState(), { type: 'failed', errCode: 'M_NOT_FOUND' });
    const disabledAfterFailure = reduceKeyBackupEvent(failed, {
      type: 'status',
      enabled: false,
    });
    expect(deriveKeyBackupPhase(disabledAfterFailure)).toBe('failed');
  });

  test('refreshing a snapshot preserves a confirmed queue count', () => {
    const confirmed = reduceKeyBackupEvent(activeState(), {
      type: 'sessionsRemaining',
      remaining: 0,
    });
    const refreshed = reconcileKeyBackupState(activeState(), confirmed);
    expect(refreshed.pendingKeysCount).toBe(0);
    expect(deriveKeyBackupPhase(refreshed)).toBe('confirmed');
  });
});
