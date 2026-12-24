import { expect, test } from 'vitest';
import { clockOf, entriesOf } from '@/app/settings-accounts';

// #4159: a reset 27 days away reads as the day and month, not as this week's weekday. The hour alone is today, the
// weekday and hour within the next six days, and the day and month with the hour further away or already past.
const at = (year: number, month: number, day: number, hour = 15, minute = 46) => new Date(year, month - 1, day, hour, minute);
const said = (date: Date, format: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en', format).format(date);
const hour = { hour: 'numeric', minute: '2-digit' } as const;
const weekdayHour = { weekday: 'short', hour: 'numeric', minute: '2-digit' } as const;
const dayMonthHour = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } as const;

test('clockOf says the hour today, the weekday within six days, and the day and month further away or yesterday', () => {
  const now = at(2026, 12, 23, 0, 28).getTime();
  const today = at(2026, 12, 23);
  expect(clockOf(today.getTime(), undefined, now)).toBe(said(today, hour));
  const inThreeDays = at(2026, 12, 26);
  expect(clockOf(inThreeDays.getTime(), undefined, now)).toBe(said(inThreeDays, weekdayHour));
  const inSixDays = at(2026, 12, 29);
  expect(clockOf(inSixDays.getTime(), undefined, now)).toBe(said(inSixDays, weekdayHour));
  const inSevenDays = at(2026, 12, 30);
  expect(clockOf(inSevenDays.getTime(), undefined, now)).toBe(said(inSevenDays, dayMonthHour));
  const inTwentySevenDays = at(2027, 1, 19);
  expect(clockOf(inTwentySevenDays.getTime(), undefined, now)).toBe(said(inTwentySevenDays, dayMonthHour));
  const yesterday = at(2026, 12, 22);
  expect(clockOf(yesterday.getTime(), undefined, now)).toBe(said(yesterday, dayMonthHour));
});

// #4660: the day is the reader's, not the machine's: one time is today in one zone and tomorrow in another.
test('clockOf judges today, the next six days and other days in the zone it is given', () => {
  const now = Date.parse('2026-12-23T20:30:00Z'); const at = '2026-12-23T22:30:00Z';
  const inZone = (time: string, zone: string, format: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en', { ...format, timeZone: zone }).format(new Date(time));
  expect(clockOf(at, 'UTC', now)).toBe(inZone(at, 'UTC', hour));
  expect(clockOf(at, 'Africa/Cairo', now)).toBe(inZone(at, 'Africa/Cairo', weekdayHour));
  expect(clockOf(at, 'America/New_York', now)).toBe(inZone(at, 'America/New_York', hour));
  // The sixth day after today in Cairo is the seventh in UTC's calendar.
  const later = Date.parse('2026-12-23T22:30:00Z'); const sixth = '2026-12-30T08:00:00Z';
  expect(clockOf(sixth, 'Africa/Cairo', later)).toBe(inZone(sixth, 'Africa/Cairo', weekdayHour));
  expect(clockOf(sixth, 'UTC', later)).toBe(inZone(sixth, 'UTC', dayMonthHour));
  expect(clockOf('no time', 'UTC', now)).toBe('');
});

// #4163: an account's email reaches its Entry only when the answer carried it (an Administrator's), null when unknown.
test('entriesOf keeps an account email only when the answer carried it', () => {
  const t = (key: string) => key;
  const signIns = { 'openai-codex': { state: 'connected' as const, flow: 'device_code' as const }, anthropic: { state: 'notConnected' as const, flow: 'external' as const } };
  const withEmail = entriesOf(t, signIns, [{ provider: 'openai-codex', account: 'a1', exhausted: false, email: 'a@example.com' },
    { provider: 'openai-codex', account: 'a2', exhausted: false, email: null }], [], {}, {});
  expect(withEmail.map(entry => entry.email)).toEqual(['a@example.com', null]);
  const without = entriesOf(t, signIns, [{ provider: 'openai-codex', account: 'a1', exhausted: false }], [], {}, {});
  expect('email' in without[0]).toBe(false);
});
