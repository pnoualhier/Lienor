import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_NOTIFICATION_PREFS,
  isWithinQuietHours,
  unsubscribeDeviceWebPush,
} from '../../services/notificationsService.ts';

function atTime(hours: number, minutes: number): Date {
  const d = new Date('2026-06-15T00:00:00');
  d.setHours(hours, minutes, 0, 0);
  return d;
}

describe('isWithinQuietHours', () => {
  test('returns false when quiet hours are unset or identical', () => {
    expect(isWithinQuietHours(DEFAULT_NOTIFICATION_PREFS, atTime(23, 0))).toBe(false);
    expect(
      isWithinQuietHours(
        { ...DEFAULT_NOTIFICATION_PREFS, quiet_hours_start: '22:00', quiet_hours_end: '22:00' },
        atTime(22, 0),
      ),
    ).toBe(false);
  });

  test('handles overnight wrap-around window accurately', () => {
    const prefs = {
      ...DEFAULT_NOTIFICATION_PREFS,
      quiet_hours_start: '22:00',
      quiet_hours_end: '07:00',
    };
    expect(isWithinQuietHours(prefs, atTime(23, 30))).toBe(true);
    expect(isWithinQuietHours(prefs, atTime(6, 59))).toBe(true);
    expect(isWithinQuietHours(prefs, atTime(7, 0))).toBe(false);
    expect(isWithinQuietHours(prefs, atTime(14, 0))).toBe(false);
  });

  test('handles same-day quiet hours window accurately', () => {
    const prefs = {
      ...DEFAULT_NOTIFICATION_PREFS,
      quiet_hours_start: '12:00',
      quiet_hours_end: '14:00',
    };
    expect(isWithinQuietHours(prefs, atTime(12, 30))).toBe(true);
    expect(isWithinQuietHours(prefs, atTime(11, 59))).toBe(false);
    expect(isWithinQuietHours(prefs, atTime(14, 0))).toBe(false);
  });
});

test('unsubscribe removes the matching server subscription and then the browser subscription', async () => {
  const originalFetch = globalThis.fetch;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const calls: string[] = [];
  const endpoint = 'https://push.example.com/subscription-1';
  const subscription = {
    endpoint,
    unsubscribe: async () => {
      calls.push('browser-unsubscribe');
      return true;
    },
  };
  const registration = {
    pushManager: {
      getSubscription: async () => subscription,
    },
  };

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serviceWorker: { getRegistration: async () => registration } },
    });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${String(input)}`);
      if (method === 'GET') {
        return {
          ok: true,
          json: async () => [
            {
              id: 'subscription-id',
              endpoint,
              endpoint_host: 'push.example.com',
              device_label: 'Test',
              is_active: true,
              created_at: new Date().toISOString(),
              last_used_at: null,
            },
          ],
        } as Response;
      }
      return { ok: true, json: async () => ({ message: 'deleted' }) } as Response;
    }) as typeof fetch;

    await unsubscribeDeviceWebPush('test-token');

    expect(calls).toEqual([
      'GET /api/v1/notifications/subscriptions',
      'DELETE /api/v1/notifications/subscriptions/subscription-id',
      'browser-unsubscribe',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  }
});
