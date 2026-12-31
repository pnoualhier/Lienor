import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_NOTIFICATION_PREFS,
  isWithinQuietHours,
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
