import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanContent } from '../lib/studio/posts.mjs';
import { awayFrom, deckOf, greeting, nextOut, postAsks, weekAhead } from '../lib/today.mjs';

const now = Date.parse('2026-12-22T10:00:00Z'), hours = by => new Date(now + by * 3600000).toISOString();
const post = (id, status, by, more = {}) => ({ id, status, at: by === null ? null : hours(by), content: cleanContent({ title: id }), revision: 1, person: 'someone', agent: null, created: hours(-100), updated: hours(-1), archived: null, ...more });
const manager = { me: 'm', manage: true, canWrite: true }, writer = { me: 'w', manage: false, canWrite: true }, viewer = { me: 'v', manage: false, canWrite: false };
const task = (id, kind) => ({ id, title: id, symbol: { kind }, createdAt: now / 1000 - 9999, agent: null, board: { slug: 'default', name: 'Default' } });
const keys = deck => deck.map(one => one.key);

test('each person is asked only what their Role may answer', () => {
  const posts = [post('review', 'review', 5), post('mine', 'changes', 5, { person: 'w' }), post('others', 'changes', 5), post('agents', 'changes', 5, { person: 'w', agent: 'a' }), post('late', 'approved', -2), post('ready', 'approved', 9), post('gone', 'review', 1, { archived: hours(-1) })];
  const asked = reader => posts.flatMap(one => { const kind = postAsks(one, reader, now); return kind ? [`${one.id}:${kind}`] : []; });
  assert.deepEqual(asked(manager), ['review:review', 'late:due']);
  assert.deepEqual(asked(writer), ['mine:changes', 'late:due']);
  assert.deepEqual(asked(viewer), []);
});
test('the most pressing decision is first: what is past its time, then what goes out soonest, with an Agent held up before a post days away', () => {
  const posts = [post('week', 'review', 160), post('no-day', 'review', null), post('tomorrow', 'review', 20), post('late', 'approved', -3)];
  const deck = deckOf({ posts, tasks: [task('t1', 'question'), task('done', 'working')], rows: [], reader: manager, now });
  assert.deepEqual(keys(deck), ['post:late', 'post:tomorrow', 'task:default:t1', 'post:week', 'post:no-day']);
  assert.deepEqual(keys(deckOf({ posts, tasks: [], rows: [], reader: manager, now, later: ['post:late', 'post:tomorrow'] })), ['post:week', 'post:no-day', 'post:late', 'post:tomorrow'], 'what is put aside is last, in its order');
});
test('a waiting row that is a post is the post itself, never a second card', () => {
  const row = { kind: 'agent_key', id: 3, title: 'A', body: '', asked_by: '', conversation_id: null, created_at: hours(-1) };
  assert.deepEqual(keys(deckOf({ posts: [], tasks: [], rows: [{ ...row, kind: 'post_review', post_id: 'x' }, row], reader: manager, now })), ['row:agent_key:3']);
});
test('the week starts today in the Company\'s zone and a rhythm day with nothing on it is a gap', () => {
  const late = Date.parse('2026-12-22T23:30:00Z');
  const week = weekAhead([post('b', 'draft', 30), post('a', 'approved', 26), post('old', 'draft', 30, { archived: hours(0) })], { days: [3, 6] }, late, 'Africa/Cairo');
  assert.equal(week.length, 7); assert.equal(week[0].day, '2026-12-23', 'past midnight in Cairo is already the next day');
  assert.deepEqual(week[0].posts.map(({ post: one }) => one.id), ['a', 'b'], 'in the order they go out');
  assert.deepEqual(week.filter(one => one.gap).map(one => one.day), ['2026-12-26']);
});
test('what goes out next is not an idea, not published and not in the past', () => {
  assert.equal(nextOut([post('idea', 'idea', 1), post('out', 'published', 2), post('past', 'approved', -1), post('b', 'draft', 9), post('a', 'approved', 5)], now)?.id, 'a');
  assert.equal(nextOut([], now), null);
});
test('the greeting follows the Company\'s clock, and a distance is said in the unit a person would use', () => {
  assert.equal(greeting(Date.parse('2026-12-22T05:00:00Z'), 'Africa/Cairo'), 'morning');
  assert.equal(greeting(Date.parse('2026-12-22T10:30:00Z'), 'Africa/Cairo'), 'afternoon');
  assert.equal(greeting(Date.parse('2026-12-22T22:30:00Z'), 'Africa/Cairo'), 'evening');
  assert.deepEqual([awayFrom(hours(.5), now), awayFrom(hours(20), now), awayFrom(hours(-18), now), awayFrom(hours(72), now)], [[30, 'minute'], [20, 'hour'], [-18, 'hour'], [3, 'day']]);
});
