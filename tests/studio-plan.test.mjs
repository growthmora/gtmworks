import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanKit } from '../lib/studio/brand.mjs';
import { planMonth } from '../lib/studio/month-plan.mjs';
import { rateOf, standout, whatWorks } from '../lib/studio/learn.mjs';
import { cleanContent, instantOf, pillarBalance, weekday } from '../lib/studio/posts.mjs';

const zone = 'Africa/Cairo';
const kit = cleanKit({ pillars: [{ name: 'Brew better', share: 40 }, { name: 'Inside the roastery', share: 25 }, { name: 'Our drinkers', share: 15 }, { name: 'Shop', share: 20 }], offerings: [{ name: 'Monthly box' }, { name: 'Winter roast' }],
  dates: [{ date: '2027-01-15', name: 'Box ships' }], rhythm: { perWeek: 4, days: [0, 1, 3, 4], times: ['09:00', '18:30'], channels: ['instagram', 'facebook', 'email'], weekStart: 0, zone } });
const now = Date.parse('2026-12-22T10:00:00Z');
let made = 0;
const post = (day, time, more = {}) => ({ id: String(++made), content: cleanContent({ channels: ['instagram'], ...more }), status: more.status ?? 'approved', at: instantOf(day, time, zone), publishedAt: null, archived: more.archived ?? null, numbers: more.numbers ?? {} });

test('an empty month is filled at the week’s rhythm, on its days, shared out as the pillars ask', () => {
  for (const turn of [0, 1, 2, 3, 4, 5]) {
    const { slots } = planMonth({ kit, posts: [], month: '2027-01', now, zone, turn });
    assert.ok(slots.length >= 15 && slots.length <= 20, `${slots.length} posts`);
    assert.equal(new Set(slots.map(one => one.day)).size, slots.length, 'one a day');
    assert.ok(slots.every(one => one.date || kit.rhythm.days.includes(weekday(one.day))));
    assert.equal(slots.find(one => one.day === '2027-01-15')?.date, 'Box ships', 'a key date gets its post');
    for (const { part, share, name } of pillarBalance(slots.map(one => ({ content: one })), kit.pillars)) assert.ok(Math.abs(part - share) <= 9, `${name} ${part}% for ${share}%`);
    const repeats = slots.filter((one, at) => at && slots[at - 1].pillar === one.pillar).length;
    assert.ok(repeats <= 1, `${repeats} repeats`);
    assert.ok(slots.every(one => !one.channels.includes('email')), 'a social plan sends no email');
    assert.ok(slots.filter(one => one.pillar === kit.pillars[3].key).every(one => one.offering), 'a selling post is about something it sells');
  }
});
test('a plan is the same until it is shuffled', () => {
  const plan = turn => JSON.stringify(planMonth({ kit, posts: [], month: '2027-01', now, zone, turn }).slots.map(({ key, ...rest }) => rest));
  assert.equal(plan(0), plan(0)); assert.notEqual(plan(0), plan(1));
});
test('what is planned already counts, and no day behind today is filled', () => {
  const posts = ['2026-12-23', '2026-12-24', '2026-12-27', '2026-12-28', '2026-12-30'].map(day => post(day, '09:00'));
  const { slots } = planMonth({ kit, posts, month: '2026-12', now, zone });
  assert.ok(slots.every(one => one.day > '2026-12-22' && !posts.some(held => held.at.startsWith(one.day))));
  assert.ok(slots.length <= 3);
  assert.equal(planMonth({ kit, posts: [], month: '2026-11', now, zone }).slots.length, 0, 'a month gone by is not planned');
  const gone = planMonth({ kit, posts: [post('2027-01-03', '09:00', { archived: '2026-12-01' })], month: '2027-01', now, zone });
  assert.ok(gone.slots.some(one => one.day === '2027-01-03'), 'an archived post holds no day');
});
test('it leans on the time and format the Company’s own posts did best with, and only when they say so', () => {
  const out = (day, time, format, saves) => post(day, time, { status: 'published', format, numbers: { reach: 1000, likes: 40, saves } });
  const posts = [out('2026-11-01', '09:00', 'carousel', 90), out('2026-11-04', '09:00', 'carousel', 80), out('2026-11-08', '18:30', 'post', 10), out('2026-11-11', '18:30', 'post', 12), out('2026-11-15', '18:30', 'post', 9)];
  const learned = whatWorks(posts, zone);
  assert.equal(learned.count, 5); assert.equal(standout(learned.part)?.key, 'morning'); assert.equal(standout(learned.format)?.key, 'carousel');
  const { slots, leans } = planMonth({ kit, posts, month: '2027-01', now, zone });
  assert.equal(leans.part, 'morning'); assert.equal(leans.format, 'carousel'); assert.ok(leans.lift > 1.15);
  assert.ok(slots.filter(one => one.time === '09:00').length > slots.length / 2 && slots.some(one => one.time === '18:30'), 'mostly the best time, still trying the other');
  assert.deepEqual(planMonth({ kit, posts: [], month: '2027-01', now, zone }).leans, { part: null, format: null, lift: 1 });
  assert.equal(rateOf({ numbers: { likes: 5 } }), null, 'no reach, no rate');
  assert.deepEqual(whatWorks([posts[0]], zone).pillar, [], 'one post teaches nothing');
});
