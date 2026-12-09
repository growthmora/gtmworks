import test from 'node:test';
import assert from 'node:assert/strict';
import { orderAgents, groupRecents, conversationAt, conversationUnread, sidebarChats, waitingLabel, themeChoices, companyAgents, moreSections, isNewFor } from '../lib/sidebar.mjs';
import { readFileSync } from 'node:fs';
import { beforeMidnight, runnerZone, uuid } from './clock.mjs';

test('the Inbox entry is named at zero too, so it stays reachable when nothing waits', () => {
 assert.deepEqual(waitingLabel(0), ['nothingWaitingOnYou']);
 assert.deepEqual(waitingLabel(3), ['thingsWaitingOnYouFew', 3]);
});

test('the Inbox count takes the singular for one thing, and Arabic\'s dual and plural forms after it (#1358)', () => {
 const en = JSON.parse(readFileSync('lib/messages/en.json', 'utf8')), ar = JSON.parse(readFileSync('lib/messages/ar.json', 'utf8'));
 const say = (catalogue, count) => { const [key, ...values] = waitingLabel(count); return catalogue[key].replace(/\{(\d+)\}/g, (_, i) => values[i]); };
 assert.equal(say(en, 1), 'One thing waiting on you');
 assert.equal(say(en, 2), 'Two things waiting on you');
 assert.equal(say(en, 11), '11 things waiting on you');
 assert.equal(say(ar, 1), 'حاجة واحدة مستنياك');
 assert.equal(say(ar, 2), 'حاجتين مستنيينك');
 assert.equal(say(ar, 3), '3 حاجات مستنياك');
 assert.equal(say(ar, 11), '11 حاجة مستنياك');
});

test('the account menu offers Light, Dark and following the Device', () => {
 assert.deepEqual(themeChoices, ['light', 'dark', 'device']);
});

test('the sidebar reads the company’s own real Agents, the main Agent first', async () => {
 const calls = [];
 const rows = [{ id: 'a', connection_id: 'ca', name: 'Ads', speciality: 'Ads', is_default: false }, { id: 'l', connection_id: 'cl', name: 'Lead', speciality: 'General', is_default: true }];
 const db = { from: table => { calls.push(['from', table]); const chain = {
  select: columns => { calls.push(['select', columns]); return chain; },
  eq: (column, value) => { calls.push(['eq', column, value]); return chain; },
  order: column => { calls.push(['order', column]); return Promise.resolve({ data: rows }); },
 }; return chain; } };
 assert.deepEqual((await companyAgents(db, 'company-1')).map(agent => agent.id), ['l', 'a']);
 assert.deepEqual(calls, [['from', 'hermes_agents'], ['select', 'id,connection_id,name,speciality,is_default,requested_by,requester_opened_at'], ['eq', 'company_id', 'company-1'], ['order', 'name']]);
 const empty = { from: () => ({ select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: null }) }) }) }) };
 assert.deepEqual(await companyAgents(empty, 'company-1'), []);
});

test('an Agent Lead made is new for the person who asked for it until they open it, and for nobody else', () => {
 const made = { is_default: false, requested_by: 'omar', requester_opened_at: null };
 assert.equal(isNewFor(made, 'omar'), true);
 assert.equal(isNewFor(made, 'sara'), false, 'another member never sees the mark');
 assert.equal(isNewFor({ ...made, requester_opened_at: '2026-06-10T09:00:00Z' }, 'omar'), false, 'opened');
 assert.equal(isNewFor({ ...made, is_default: true }, 'omar'), false, 'the main Agent is never new');
 assert.equal(isNewFor({ is_default: false, requested_by: null, requester_opened_at: null }, 'omar'), false, 'an attached Agent was asked for by nobody');
});

test('the main Agent, Lead, comes first and the rest keep their name order', () => {
 const agents = [{ id: 'a', name: 'Ads', is_default: false }, { id: 'l', name: 'Lead', is_default: true }, { id: 'c', name: 'Critic', is_default: false }];
 assert.deepEqual(orderAgents(agents).map(agent => agent.id), ['l', 'a', 'c']);
 assert.deepEqual(orderAgents([]), []);
});

test('recent chats fall into Today, Yesterday and Earlier by the local day, newest first in each', () => {
 const now = new Date(2026, 10, 12, 9, 0);
 const at = (day, hour) => new Date(2026, 10, day, hour, 0).toISOString();
 const groups = groupRecents([
  { id: 'old', at: at(3, 10) },
  { id: 'today-early', at: at(12, 0) },
  { id: 'yesterday', at: at(11, 23) },
  { id: 'today-late', at: at(12, 8) },
  { id: 'two-days', at: at(10, 12) },
 ], now);
 assert.deepEqual(groups.map(group => [group.day, group.items.map(item => item.id)]), [
  ['today', ['today-late', 'today-early']],
  ['yesterday', ['yesterday']],
  ['earlier', ['two-days', 'old']],
 ]);
});

// The day boundary in the runner's own zone, which the nightly time zones run repeats under Cairo and a west zone (#266).
test('just before local midnight, today starts at the last local midnight and a second earlier is yesterday', () => {
 const now = beforeMidnight('2026-11-17');
 const midnight = beforeMidnight('2026-11-16', runnerZone, 0).getTime();
 const groups = groupRecents([
  { id: uuid(1), at: new Date(now.getTime() - 60000).toISOString() },
  { id: uuid(2), at: new Date(midnight + 1000).toISOString() },
  { id: uuid(3), at: new Date(midnight - 1000).toISOString() },
 ], now);
 assert.deepEqual(groups.map(group => [group.day, group.items.map(item => item.id)]), [['today', [uuid(1), uuid(2)]], ['yesterday', [uuid(3)]]]);
});

test('a day with no chats has no group', () => {
 const now = new Date(2026, 10, 12, 9, 0);
 assert.deepEqual(groupRecents([], now), []);
 assert.deepEqual(groupRecents([{ id: 'x', at: new Date(2026, 10, 1).toISOString() }], now).map(group => group.day), ['earlier']);
});

test('"More sections" reaches every existing section the reference has no place for, each named in both languages', () => {
 assert.deepEqual(moreSections.map(([path]) => path), ['home', 'skills', 'approvals', 'usage', 'agents']);
 for (const language of ['en', 'ar']) {
  const catalogue = JSON.parse(readFileSync(new URL(`../lib/messages/${language}.json`, import.meta.url), 'utf8'));
  for (const [path, key] of moreSections) assert.ok(catalogue[key], `${language}: ${path} has a name`);
 }
});

test('a pinned Conversation sits in Pinned above the days, and unpinned it returns to its day (#1479)', () => {
 const now = new Date(2026, 10, 12, 9, 0);
 const at = (day, hour) => new Date(2026, 10, day, hour).toISOString();
 const chats = [{ id: 'today', at: at(12, 8) }, { id: 'old', at: at(3, 10), pinned: true }, { id: 'older-pin', at: at(2, 10), pinned: true }];
 assert.deepEqual(groupRecents(chats, now).map(group => [group.day, group.items.map(item => item.id)]), [['pinned', ['old', 'older-pin']], ['today', ['today']]]);
 assert.deepEqual(groupRecents(chats.map(chat => ({ ...chat, pinned: false })), now).map(group => [group.day, group.items.map(item => item.id)]), [['today', ['today']], ['earlier', ['old', 'older-pin']]]);
});

test('a Conversation is unread while its last activity is newer than its person last read it, or once marked unread (#1479)', () => {
 assert.equal(conversationUnread({ at: '2026-12-04T10:05:00Z', readAt: '2026-12-04T10:00:00Z', archived: false }), true);
 assert.equal(conversationUnread({ at: '2026-12-04T10:00:00Z', readAt: '2026-12-04T10:05:00Z', archived: false }), false);
 assert.equal(conversationUnread({ at: '2026-12-04T10:00:00Z', readAt: null, archived: false }), true, 'marked unread');
 assert.equal(conversationUnread({ at: '2026-12-04T10:05:00Z', readAt: null, archived: true }), false, 'an archived one is never counted');
});

// #2050: the list dates a row by the Turn this process heard in it too, so a Step landing while the person is away marks
// the row unread at the sidebar's next read, though the session list it was read from is still fresh.
test('a Turn this process heard in a Conversation dates its row, though the session list is older (#2050)', () => {
 const last = '2026-12-09T05:11:28Z', session = '2026-12-09T05:11:34Z', step = Date.parse('2026-12-09T05:11:41Z');
 assert.equal(conversationAt({ session, heardAt: step, last }), '2026-12-09T05:11:41.000Z');
 assert.equal(conversationUnread({ at: conversationAt({ session, heardAt: step, last }), readAt: '2026-12-09T05:11:35Z', archived: false }), true, 'the Step is newer than the read');
 assert.equal(conversationAt({ session, heardAt: Date.parse('2026-12-09T05:11:31Z'), last }), '2026-12-09T05:11:34.000Z', 'an older Turn time never moves the row back');
 assert.equal(conversationAt({ session: null, heardAt: null, last }), '2026-12-09T05:11:28.000Z', 'no session and no Turn: the row');
});

test('the sidebar keeps the twenty newest current Conversations, and every pinned or unread one besides (#1479)', () => {
 const chats = Array.from({ length: 25 }, (_, n) => ({ id: `c${n}`, at: new Date(Date.UTC(2026, 11, 4, 0, 60 - n)).toISOString(), archived: false, pinned: n === 23, unread: n === 24 }));
 chats.push({ id: 'archived', at: '2026-12-05T00:00:00Z', archived: true, pinned: false, unread: false });
 const kept = sidebarChats(chats).map(chat => chat.id);
 assert.deepEqual(kept, [...Array.from({ length: 20 }, (_, n) => `c${n}`), 'c23', 'c24']);
});
