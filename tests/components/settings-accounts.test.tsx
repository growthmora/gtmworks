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
  expect(clockOf(today.getTime(), now)).toBe(said(today, hour));
  const inThreeDays = at(2026, 12, 26);
  expect(clockOf(inThreeDays.getTime(), now)).toBe(said(inThreeDays, weekdayHour));
  const inSixDays = at(2026, 12, 29);
  expect(clockOf(inSixDays.getTime(), now)).toBe(said(inSixDays, weekdayHour));
  const inSevenDays = at(2026, 12, 30);
  expect(clockOf(inSevenDays.getTime(), now)).toBe(said(inSevenDays, dayMonthHour));
  const inTwentySevenDays = at(2027, 1, 19);
  expect(clockOf(inTwentySevenDays.getTime(), now)).toBe(said(inTwentySevenDays, dayMonthHour));
  const yesterday = at(2026, 12, 22);
  expect(clockOf(yesterday.getTime(), now)).toBe(said(yesterday, dayMonthHour));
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
