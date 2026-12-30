import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeConversations, arrangeProjects, projectsFiltered, moveTo, moveBy, sidebarSections, conversationsFiltered, dayAhead, drawPlaces, groupFolded, isPlaced, isQuiet, movePlaces, placesOf, sinceMoved, standingCounts, standingOf, toggleGroup, waitsOnOwner, defaultSidebarView, sidebarView, orderAgents, dayGroup, groupRecents, conversationAt, conversationUnread, sidebarChats, waitingLabel, companyAgents, moreSections, isNewFor, settleSnooze, snoozePresets, addSavedView, renameSavedView, updateSavedView, removeSavedView, applySavedView, savedViewMost, agentsByName, firstAgents, lastUsedAgents, toggleAgentNames } from '../lib/sidebar.mjs';
import { beforeMidnight, runnerZone, uuid } from './clock.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';
import { settingsHref } from '../lib/settings-sections.mjs';

test('the Inbox entry is named at zero too, so it stays reachable when nothing waits', () => {
 assert.deepEqual(waitingLabel(0), ['nothingWaitingOnYou']);
 assert.deepEqual(waitingLabel(3), ['thingsWaitingOnYouFew', 3]);
});

test('the Inbox count takes the singular for one thing, and its counted forms after it (#1358)', () => {
 const en = appMessages;
 const say = (catalogue, count) => { const [key, ...values] = waitingLabel(count); return catalogue[key].replace(/\{(\d+)\}/g, (_, i) => values[i]); };
 assert.equal(say(en, 1), 'One thing waiting on you');
 assert.equal(say(en, 2), 'Two things waiting on you');
 assert.equal(say(en, 11), '11 things waiting on you');
});

test('the sidebar reads the company’s own real Agents, the main Agent first', async () => {
 const calls = [];
 const rows = [{ id: 'a', connection_id: 'ca', name: 'Ads', is_default: false }, { id: 'l', connection_id: 'cl', name: 'Lead', is_default: true }];
 const db = { from: table => { calls.push(['from', table]); const chain = {
  select: columns => { calls.push(['select', columns]); return chain; },
  eq: (column, value) => { calls.push(['eq', column, value]); return chain; },
  order: column => { calls.push(['order', column]); return Promise.resolve({ data: rows }); },
 }; return chain; } };
 assert.deepEqual((await companyAgents(db, 'company-1')).map(agent => agent.id), ['l', 'a']);
 assert.deepEqual(calls, [['from', 'hermes_agents'], ['select', 'id,connection_id,name,is_default,requested_by,requester_opened_at'], ['eq', 'company_id', 'company-1'], ['order', 'name']]);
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

test('the main Agent, Lead, comes first and the rest are by name, an Arabic one as it is read', () => {
 const agents = [{ id: 'e', name: 'إسراء', is_default: false }, { id: 'c', name: 'Critic', is_default: false }, { id: 'l', name: 'Lead', is_default: true }, { id: 'h', name: 'احمد', is_default: false }, { id: 'a', name: 'Ads', is_default: false }];
 assert.deepEqual(orderAgents(agents).map(agent => agent.id), ['l', 'a', 'c', 'h', 'e']);
 assert.deepEqual(orderAgents([]), []);
});

test('recent chats fall into Today, Yesterday, This week, This month and Older by the local day, newest first in each (#3907)', () => {
 const now = new Date(2026, 11, 16, 9, 0);
 const at = (month, day, hour) => new Date(2026, month, day, hour, 0).toISOString();
 const groups = groupRecents([
  { id: 'older', at: at(10, 30, 10) },
  { id: 'today-early', at: at(11, 16, 0) },
  { id: 'yesterday', at: at(11, 15, 23) },
  { id: 'today-late', at: at(11, 16, 8) },
  { id: 'week', at: at(11, 13, 12) },
  { id: 'month', at: at(11, 8, 12) },
  { id: 'month-newer', at: at(11, 12, 12) },
 ], now);
 assert.deepEqual(groups.map(group => [group.day, group.items.map(item => item.id)]), [
  ['today', ['today-late', 'today-early']],
  ['yesterday', ['yesterday']],
  ['thisWeek', ['week']],
  ['thisMonth', ['month-newer', 'month']],
  ['older', ['older']],
 ]);
});

test('day groups respect the locale’s first day of the week, Monday when it has none, and a week or month turn (#3907)', () => {
 const at = (year, month, day, hour = 12) => new Date(year, month, day, hour).toISOString();
 const now = new Date(2026, 11, 16, 9, 0); // Wednesday, December 16, 2026
 const on = (value, locale) => dayGroup(value, now, locale);
 assert.equal(on(at(2026, 11, 16), 'en-US'), 'today');
 assert.equal(on(at(2026, 11, 15), 'en-US'), 'yesterday');
 assert.equal(on(at(2026, 11, 13), 'en-US'), 'thisWeek', 'en-US starts the week on Sunday');
 assert.equal(on(at(2026, 11, 12), 'en-US'), 'thisMonth', 'Saturday is before the week, still this month');
 assert.equal(on(at(2026, 11, 8), 'en-US'), 'thisMonth');
 assert.equal(on(at(2026, 10, 30), 'en-US'), 'older');
 assert.equal(on(at(2026, 11, 14), 'en-GB'), 'thisWeek', 'en-GB starts the week on Monday');
 assert.equal(on(at(2026, 11, 13), 'en-GB'), 'thisMonth', 'Sunday is before a Monday week');
 assert.equal(on(at(2026, 11, 14), ''), 'thisWeek', 'a locale with no week info starts on Monday');
 assert.equal(on(at(2026, 11, 13), ''), 'thisMonth', 'Sunday is before the fallback Monday');
 // The week turns into the month before: Saturday January 2, 2027's Sunday week began on December 27, 2026.
 const january2 = new Date(2027, 0, 2, 9, 0);
 assert.equal(dayGroup(at(2026, 11, 31), january2, 'en-US'), 'thisWeek');
 assert.equal(dayGroup(at(2026, 11, 26), january2, 'en-US'), 'older');
 assert.equal(dayGroup(at(2027, 0, 1), january2, 'en-US'), 'yesterday');
 // The month turns before the week: Sunday January 10, 2027 splits this month from this week.
 const january15 = new Date(2027, 0, 15, 9, 0);
 assert.equal(dayGroup(at(2027, 0, 10), january15, 'en-US'), 'thisWeek');
 assert.equal(dayGroup(at(2027, 0, 9), january15, 'en-US'), 'thisMonth');
 assert.equal(dayGroup(at(2026, 11, 31), january15, 'en-US'), 'older');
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
 assert.deepEqual(groupRecents([{ id: 'x', at: new Date(2026, 10, 1).toISOString() }], now).map(group => group.day), ['thisMonth']);
});

test('"More sections" reaches every existing section the rail has no place for, each named', () => {
 // Waiting on you and Agents are the rail's Inbox and Agents places (#3701).
 assert.deepEqual(moreSections.map(([path, key]) => [path, key]), [['home', 'home'], ['skills', 'skills'], ['library', 'library'], ['settings?section=usage&period=30', 'usage']], 'the Library sits beside Skills (#2786)');
 // Usage opens Settings' own Usage address (#3483), as the Numbers board's link does: its old address only redirects there,
 // and a link to it leaves that redirect under Settings, which sends the router back to Settings over and over and can
 // undo the move Close makes.
 const usage = moreSections.find(([, key]) => key === 'usage')[0];
 assert.equal(`/c/x/${usage}`, settingsHref('x', 'usage', { period: '30' }));
 for (const [path, key] of moreSections) assert.ok(appMessages[key], `${path} has a name`);
});

test('a pinned Conversation sits in Pinned above the days, and unpinned it returns to its day (#1479)', () => {
 const now = new Date(2026, 10, 12, 9, 0);
 const at = (day, hour) => new Date(2026, 10, day, hour).toISOString();
 const chats = [{ id: 'today', at: at(12, 8) }, { id: 'old', at: at(3, 10), pinned: true }, { id: 'older-pin', at: at(2, 10), pinned: true }];
 assert.deepEqual(groupRecents(chats, now).map(group => [group.day, group.items.map(item => item.id)]), [['pinned', ['old', 'older-pin']], ['today', ['today']]]);
 assert.deepEqual(groupRecents(chats.map(chat => ({ ...chat, pinned: false })), now).map(group => [group.day, group.items.map(item => item.id)]), [['today', ['today']], ['thisMonth', ['old', 'older-pin']]]);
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

// A person filters to an Agent they last wrote to months ago: its Conversations are listed though none is among the newest of all.
test('a filtered sidebar lists the twenty newest of what it is filtered to, besides the twenty newest of all', () => {
 const chats = Array.from({ length: 90 }, (_, n) => ({ id: `c${n}`, at: new Date(Date.UTC(2026, 11, 4, 0, 90 - n)).toISOString(), agent: n < 40 ? 'daily' : 'rare', archived: n === 41, pinned: false, unread: false }));
 const kept = sidebarChats(chats, 20, chat => chat.agent === 'rare');
 assert.deepEqual(kept.filter(chat => chat.agent === 'daily').length, 20);
 assert.deepEqual(kept.filter(chat => chat.agent === 'rare').map(chat => chat.id), ['c40', ...Array.from({ length: 19 }, (_, n) => `c${n + 42}`)]);
});

// #3426: the sidebar's own view. The Conversations a person lists are sorted, grouped and filtered as they chose, and
// the pinned ones stay on top in every combination.
const viewChats = (() => {
 const at = (day, hour) => new Date(2026, 10, day, hour).toISOString();
 return [
  { id: 'brief', title: 'Brief', agent: 'ads', at: at(12, 8), created: at(1, 9), unread: true },
  { id: 'audit', title: 'audit', agent: 'lead', at: at(11, 20), created: at(11, 19) },
  { id: 'copy', title: 'Copy', agent: 'ads', at: at(3, 10), created: at(10, 9) },
  { id: 'pin-old', title: 'Zeta', agent: 'lead', at: at(2, 10), created: at(2, 9), pinned: true },
  { id: 'pin-new', title: 'Alpha', agent: 'ads', at: at(12, 7), created: at(12, 6), pinned: true, unread: true },
 ];
})();
const shape = arranged => arranged.groups.map(group => [group.key, group.items.map(item => item.id)]);
const viewWith = conversations => sidebarView({ conversations }, { admin: true });
const arrangeAt = (conversations, extra = {}) => arrangeConversations(viewChats, viewWith(conversations), { now: new Date(2026, 10, 12, 9, 0), ...extra });

test('Group by day, the last activity first and nothing filtered, is the list as it was before a view (#3426)', () => {
 const arranged = arrangeConversations(viewChats, viewWith({ group: 'day' }), { now: new Date(2026, 10, 12, 9, 0) });
 assert.deepEqual(shape(arranged), [['pinned', ['pin-new', 'pin-old']], ['today', ['brief']], ['yesterday', ['audit']], ['thisMonth', ['copy']]]);
 assert.equal(arranged.hidden, 0);
 assert.deepEqual(shape(arranged), groupRecents(viewChats, new Date(2026, 10, 12, 9, 0)).map(group => [group.day, group.items.map(item => item.id)]));
});

test('Group by day puts rows under Today, Yesterday, This week, This month and Older, Pinned above them (#3907)', () => {
 const now = new Date(2026, 11, 16, 9, 0);
 const at = (month, day, hour) => new Date(2026, month, day, hour).toISOString();
 const chats = [
  { id: 'older', at: at(10, 30, 10) },
  { id: 'today', at: at(11, 16, 8) },
  { id: 'yesterday', at: at(11, 15, 8) },
  { id: 'week', at: at(11, 13, 8) },
  { id: 'month', at: at(11, 8, 8) },
  { id: 'pin', at: at(10, 2, 8), pinned: true },
 ];
 const arranged = arrangeConversations(chats, viewWith({ group: 'day' }), { now });
 assert.deepEqual(shape(arranged), [
  ['pinned', ['pin']],
  ['today', ['today']],
  ['yesterday', ['yesterday']],
  ['thisWeek', ['week']],
  ['thisMonth', ['month']],
  ['older', ['older']],
 ]);
});

test('Sort orders every group by last activity, by when it was started, or by name; Pinned stays first (#3426)', () => {
 assert.deepEqual(shape(arrangeAt({ group: 'none', sort: 'activity' })), [['pinned', ['pin-new', 'pin-old']], ['all', ['brief', 'audit', 'copy']]]);
 assert.deepEqual(shape(arrangeAt({ group: 'none', sort: 'created' })), [['pinned', ['pin-new', 'pin-old']], ['all', ['audit', 'copy', 'brief']]]);
 assert.deepEqual(shape(arrangeAt({ group: 'none', sort: 'name' })), [['pinned', ['pin-new', 'pin-old']], ['all', ['audit', 'brief', 'copy']]], 'by name, whatever the case');
 assert.deepEqual(shape(arrangeAt({ group: 'day', sort: 'name' })), [['pinned', ['pin-new', 'pin-old']], ['today', ['brief']], ['yesterday', ['audit']], ['thisMonth', ['copy']]]);
 assert.deepEqual(shape(arrangeAt({ group: 'day', sort: 'created' })).slice(0, 1), [['pinned', ['pin-new', 'pin-old']]]);
});

test('Group puts the Conversations under their Agent, their project, their day, or under none; Pinned stays first (#3426)', () => {
 const agents = [{ id: 'lead', name: 'Lead' }, { id: 'ads', name: 'Ads' }];
 assert.deepEqual(shape(arrangeAt({ group: 'agent' }, { agents })), [['pinned', ['pin-new', 'pin-old']], ['agent:lead', ['audit']], ['agent:ads', ['brief', 'copy']]], 'in the sidebar\'s order of Agents');
 const projects = [{ key: 'ads p1', name: 'Launch' }];
 const projectOf = id => (id === 'copy' || id === 'pin-new' ? projects[0] : null);
 assert.deepEqual(shape(arrangeAt({ group: 'project' }, { projects, projectOf })), [['pinned', ['pin-new', 'pin-old']], ['project:ads p1', ['copy']], ['project:', ['brief', 'audit']]], 'those in no project last');
 assert.deepEqual(shape(arrangeAt({ group: 'none' })), [['pinned', ['pin-new', 'pin-old']], ['all', ['brief', 'audit', 'copy']]]);
 const named = arrangeAt({ group: 'agent' }, { agents }).groups.find(group => group.key === 'agent:ads');
 assert.equal(named.name, 'Ads', 'a group carries its Agent\'s name');
});

test('Filter keeps the unread ones, or those of the chosen Agents, pinned ones too, and counts what it hid (#3426)', () => {
 const unread = arrangeAt({ group: 'none', unread: true });
 assert.deepEqual(shape(unread), [['pinned', ['pin-new']], ['all', ['brief']]]);
 assert.equal(unread.hidden, 3);
 const lead = arrangeAt({ group: 'day', agents: ['lead'] });
 assert.deepEqual(shape(lead), [['pinned', ['pin-old']], ['yesterday', ['audit']]]);
 assert.equal(lead.hidden, 3);
 const both = arrangeAt({ group: 'none', agents: ['lead', 'ads'], unread: true });
 assert.deepEqual(shape(both), [['pinned', ['pin-new']], ['all', ['brief']]]);
 const none = arrangeAt({ unread: true, agents: ['lead'] });
 assert.deepEqual(none.groups, []);
 assert.equal(none.hidden, 5);
 assert.equal(conversationsFiltered(viewWith({ unread: true })), true);
 assert.equal(conversationsFiltered(viewWith({ agents: ['lead'] })), true);
 assert.equal(conversationsFiltered(viewWith({ everyone: true })), true);
 assert.equal(conversationsFiltered(viewWith({ people: ['mona'] })), true);
 assert.equal(conversationsFiltered(defaultSidebarView), false);
});

test('People keeps Me by default, Everyone or chosen people, and Group by Person puts the reader first with Pinned on top (#3904)', () => {
 const at = (day, hour) => new Date(2026, 10, day, hour).toISOString();
 const chats = [
  { id: 'omar-brief', title: 'Brief', agent: 'lead', owner: 'omar', at: at(12, 8), unread: true },
  { id: 'omar-pin', title: 'Pinned', agent: 'lead', owner: 'omar', at: at(2, 10), pinned: true },
  { id: 'mona-copy', title: 'Copy', agent: 'ads', owner: 'mona', at: at(12, 7) },
  { id: 'mona-other', title: 'Zeta', agent: 'ads', owner: 'mona', at: at(12, 6) },
 ];
 const people = [{ id: 'omar', name: 'Omar' }, { id: 'mona', name: 'Mona' }];
 const arrange = (conversations, extra = {}) => arrangeConversations(chats, viewWith({ group: 'day', ...conversations }), { now: new Date(2026, 10, 12, 9, 0), people, person: 'omar', ...extra });
 assert.deepEqual(shape(arrange({})), [['pinned', ['omar-pin']], ['today', ['omar-brief']]], 'Me keeps the reader\'s own');
 assert.equal(arrange({}).hidden, 2);
 assert.deepEqual(shape(arrange({ everyone: true })), [['pinned', ['omar-pin']], ['today', ['omar-brief', 'mona-copy', 'mona-other']]], 'Everyone keeps every person\'s, Pinned on top');
 assert.deepEqual(shape(arrange({ people: ['mona'] })), [['today', ['mona-copy', 'mona-other']]], 'chosen people keep theirs');
 assert.equal(arrange({ people: ['mona'] }).hidden, 2);
 const grouped = arrange({ everyone: true, group: 'person' });
 assert.deepEqual(shape(grouped), [['pinned', ['omar-pin']], ['person:omar', ['omar-brief']], ['person:mona', ['mona-copy', 'mona-other']]], 'under their person, the reader first');
 assert.deepEqual(grouped.groups.slice(1).map(group => group.name), ['Omar', 'Mona']);
 assert.equal(grouped.groups[0].key, 'pinned', 'Pinned stays first');
});

// #4434: the list opens on who waits. The order and what each group holds are the approved drawing's.
test('Group by status puts Waiting on you above Pinned, then Finished, Working, Recent and Older, and keeps the sort and filters (#3905, #4434)', () => {
 const at = (day, hour) => new Date(2026, 10, day, hour).toISOString();
 const chats = [
  { id: 'stopped', title: 'Beta wait', agent: 'lead', owner: 'me', at: at(12, 8), status: 'waiting', unread: true },
  { id: 'asked', title: 'Asked', agent: 'ads', owner: 'me', at: at(3, 8), status: 'idle', asks: true },
  { id: 'asked-goes-on', title: 'Goes on', agent: 'ads', owner: 'me', at: at(12, 7), status: 'running', asks: true, unread: true },
  { id: 'done', title: 'Done', agent: 'ads', owner: 'me', at: at(12, 6), unread: true },
  { id: 'new', title: 'Zeta idle', agent: 'lead', owner: 'me', at: at(12, 5), status: 'idle' },
  { id: 'week', title: 'Alpha idle', agent: 'lead', owner: 'me', at: at(5, 10), status: 'idle' },
  { id: 'old', title: 'Old idle', agent: 'ads', owner: 'me', at: at(5, 8), status: 'idle' },
  { id: 'pin', title: 'Pinned', agent: 'lead', owner: 'me', at: at(1, 5), pinned: true },
  { id: 'pin-asks', title: 'Pinned asks', agent: 'lead', owner: 'me', at: at(1, 6), pinned: true, asks: true },
  { id: 'later', title: 'Later', agent: 'lead', owner: 'me', at: at(12, 8), asks: true, snoozedUntil: at(13, 9) },
  { id: 'mona-asks', title: 'Hers', agent: 'ads', owner: 'mona', at: at(12, 4), asks: true },
  { id: 'mona-works', title: 'Hers too', agent: 'ads', owner: 'mona', at: at(2, 4), status: 'running' },
 ];
 const arrange = (conversations, extra = {}) => arrangeConversations(chats, viewWith({ group: 'status', ...conversations }), {
  now: new Date(2026, 10, 12, 9, 0), agents: [{ id: 'lead', name: 'Lead' }, { id: 'ads', name: 'Ads' }], people: [{ id: 'me', name: 'Me' }, { id: 'mona', name: 'Mona' }], person: 'me', ...extra,
 });
 const mine = [['waiting', ['stopped', 'asked', 'pin-asks']], ['pinned', ['pin']], ['finished', ['done']], ['working', ['asked-goes-on']], ['recent', ['new', 'week']], ['older', ['old']]];
 assert.deepEqual(shape(arrange({})), mine, 'a pinned one that waits is under Waiting on you; the 7 days are counted by the hour');
 assert.deepEqual(arrange({}).snoozed.map(chat => chat.id), ['later'], 'a snoozed one waits for its time');
 assert.equal(standingOf(chats.find(chat => chat.id === 'later'), 'me'), '');
 assert.equal(arrange({}).hidden, 2);
 assert.deepEqual(shape(arrange({ everyone: true })), [...mine.slice(0, 4), ['recent', ['new', 'mona-asks', 'week']], ['older', ['old', 'mona-works']]], 'another person\'s asks nothing of the reader');
 assert.deepEqual(shape(arrange({ sort: 'name' })).slice(0, 1), [['waiting', ['asked', 'stopped', 'pin-asks']]], 'each group keeps the Sort');
 assert.deepEqual(shape(arrange({ unread: true })), [['waiting', ['stopped']], ['finished', ['done']], ['working', ['asked-goes-on']]]);
 assert.deepEqual(shape(arrange({ agents: ['lead'] })), [['waiting', ['stopped', 'pin-asks']], ['pinned', ['pin']], ['recent', ['new', 'week']]]);
 assert.equal(arrange({ group: 'day' }).groups[0].key, 'pinned', 'every other grouping keeps Pinned on top');
 assert.deepEqual(standingCounts(chats, 'me'), { waiting: 3, finished: 1 }, 'the phone\'s button counts the reader\'s own, none snoozed');
 assert.deepEqual(['mona-asks', 'mona-works', 'asked'].map(id => waitsOnOwner(chats.find(chat => chat.id === id), 'me')), [true, false, false]);
});

// #5385: an answer that never came is not finished work.
test('an unread chat whose last Turn left no answer stands under Waiting on you as unanswered, above Pinned, and is counted there until it is read', () => {
 const chats = [
  { id: 'failed', at: '2026-12-27T08:00:00Z', unread: true, unanswered: true }, { id: 'failed-pinned', at: '2026-12-27T07:00:00Z', unread: true, unanswered: true, pinned: true },
  { id: 'failed-read', at: '2026-12-27T06:00:00Z', unanswered: true }, { id: 'again', at: '2026-12-27T05:00:00Z', unread: true, unanswered: true, status: 'running' },
  { id: 'later', at: '2026-12-27T04:00:00Z', unread: true, unanswered: true, snoozedUntil: '2026-12-28T04:00:00Z' }, { id: 'done', at: '2026-12-27T03:00:00Z', unread: true },
  { id: 'hers', at: '2026-12-27T02:00:00Z', owner: 'mona', unread: true, unanswered: true },
 ];
 assert.deepEqual(chats.map(chat => standingOf(chat, 'me')), ['unanswered', 'unanswered', '', 'working', '', 'finished', '']);
 const arranged = arrangeConversations(chats, viewWith({ group: 'status', everyone: true }), { now: new Date('2026-12-27T09:00:00Z'), person: 'me' });
 assert.deepEqual(shape(arranged), [['waiting', ['failed', 'failed-pinned']], ['finished', ['done']], ['working', ['again']], ['recent', ['failed-read', 'hers']]]);
 assert.deepEqual(standingCounts(chats, 'me'), { waiting: 2, finished: 1 });
});

test('the list opens by status on two lines, with Older and Snoozed folded, and a fold is kept by its grouping (#4434)', () => {
 const { group, rows, sort, then } = defaultSidebarView.conversations;
 assert.deepEqual([group, rows, sort, then], ['status', 'two', 'activity', 'none']);
 const folded = view => ['waiting', 'recent', 'older', 'snoozed'].filter(key => groupFolded(view, key));
 assert.deepEqual(folded(defaultSidebarView), ['older', 'snoozed']);
 const opened = sidebarView(toggleGroup(toggleGroup(defaultSidebarView, 'older'), 'waiting'));
 assert.deepEqual(folded(opened), ['waiting', 'snoozed'], 'kept through a save and a read');
 assert.deepEqual(folded(toggleGroup(toggleGroup(opened, 'older'), 'waiting')), ['older', 'snoozed'], 'and back');
 const byDay = { ...opened, conversations: { ...opened.conversations, group: 'day' } };
 assert.deepEqual(['older', 'snoozed'].filter(key => groupFolded(byDay, key)), ['snoozed'], 'Older by day starts open');
 assert.equal(groupFolded(sidebarView({ conversations: { group: 'agent', then: 'day', folded: ['agent:lead>today'] } }), 'today', 'agent:lead'), true, 'an inner fold kept before stays');
 const inner = sidebarView({ conversations: { group: 'agent', then: 'status' } });
 assert.deepEqual([groupFolded(inner, 'older', 'agent:lead'), groupFolded(inner, 'recent', 'agent:lead'), groupFolded(toggleGroup(inner, 'older', 'agent:lead'), 'older', 'agent:lead'), groupFolded(toggleGroup(inner, 'older', 'agent:lead'), 'older', 'agent:ads')], [true, false, false, true], 'Older under another group starts folded too, each on its own');
 assert.deepEqual([isQuiet(defaultSidebarView, 'recent'), isQuiet(defaultSidebarView, 'finished'), isQuiet(byDay, 'older')], [true, false, false]);
});

test('a row says how long ago it moved, and a snoozed one when it is back (#4434)', () => {
 const now = new Date(2026, 11, 23, 11, 20);
 const ago = minutes => sinceMoved(new Date(now.getTime() - minutes * 60000).toISOString(), now);
 assert.deepEqual([ago(-1), ago(0), ago(12), ago(59), ago(60), ago(60 * 23), ago(60 * 24), ago(60 * 24 * 9)],
  [['sbRowNow'], ['sbRowNow'], ['sbRowMinutes', 12], ['sbRowMinutes', 59], ['sbRowHours', 1], ['sbRowHours', 23], ['sbRowDays', 1], ['sbRowDays', 9]]);
 const ahead = (day, hour) => dayAhead(new Date(2026, 11, day, hour).toISOString(), now);
 assert.deepEqual([ahead(23, 14), ahead(24, 9), ahead(28, 9), ahead(30, 9)], ['today', 'tomorrow', 'week', 'later']);
});

test('while the places are held a row stays where it was, says what is new, and only what the person moved moves (#4434)', () => {
 const chat = (id, extra = {}) => ({ id, at: '2026-11-12T08:00:00Z', ...extra });
 const was = [{ key: 'working', items: [chat('a'), chat('b')] }, { key: 'recent', items: [chat('c'), chat('d')] }];
 const places = placesOf(was);
 const now = [{ key: 'waiting', items: [chat('b', { asks: true })] }, { key: 'finished', items: [chat('a', { unread: true })] }, { key: 'recent', items: [chat('new'), chat('d')] }];
 const drawn = drawPlaces(places, now);
 assert.deepEqual(shape({ groups: drawn }), [['working', ['a', 'b']], ['recent', ['d']]], 'one that left the list goes; a new one waits');
 assert.equal(drawn[0].items[1].asks, true, 'what the row says is as it is now');
 assert.equal(isPlaced(places, 'new'), false);
 const moved = [{ key: 'pinned', items: [chat('d')] }, { key: 'recent', items: [chat('c'), chat('new')] }, { key: 'working', items: [chat('a'), chat('b')] }];
 assert.deepEqual(shape({ groups: drawPlaces(movePlaces(places, moved, ['d']), moved) }), [['pinned', ['d']], ['working', ['a', 'b']], ['recent', ['c']]]);
 assert.deepEqual(shape({ groups: drawPlaces(movePlaces(places, moved, ['new']), moved) }), [['working', ['a', 'b']], ['recent', ['c', 'new', 'd']]], 'after the row it follows');
 const inner = groups => [{ key: 'agent:x', items: [], groups }];
 const nested = placesOf(inner([{ key: 'today', items: [chat('a')] }, { key: 'older', items: [chat('b')] }]));
 const next = inner([{ key: 'today', items: [chat('b'), chat('a')] }]);
 assert.deepEqual(drawPlaces(movePlaces(nested, next, ['b']), next)[0].groups.map(one => [one.key, one.items.map(item => item.id)]), [['today', ['b', 'a']]]);
});

test('Rows is two lines by default and one when stored, and an unknown choice is two lines (#3906, #4434)', () => {
 assert.equal(sidebarView({ conversations: { rows: 'one' } }).conversations.rows, 'one', 'a stored view keeps One line');
 assert.equal(sidebarView({ conversations: { rows: 'three' } }).conversations.rows, 'two', 'an unknown Rows choice is Two lines');
});

test('the sidebar keeps a waiting or working Conversation besides the twenty newest (#3905)', () => {
 const chats = Array.from({ length: 25 }, (_, n) => ({ id: `c${n}`, at: new Date(Date.UTC(2026, 11, 4, 0, 60 - n)).toISOString(), archived: false, pinned: false, unread: false }));
 chats.push(
  { id: 'waiting', at: '2026-12-01T00:00:00Z', archived: false, pinned: false, unread: false, status: 'waiting' },
  { id: 'working', at: '2026-12-01T00:00:00Z', archived: false, pinned: false, unread: false, status: 'running' },
  { id: 'idle-old', at: '2026-12-01T00:00:00Z', archived: false, pinned: false, unread: false, status: 'idle' },
 );
 const kept = sidebarChats(chats).map(chat => chat.id);
 assert.ok(kept.includes('waiting') && kept.includes('working'), 'a Turn waiting on the person or working stays in the panel');
 assert.ok(!kept.includes('idle-old'), 'an idle old one stays out');
});

test('a stored People or Person choice is dropped when read by someone who is not an Administrator (#3904)', () => {
 const at = (day, hour) => new Date(2026, 10, day, hour).toISOString();
 const chats = [
  { id: 'own', owner: 'omar', at: at(12, 8) },
  { id: 'mona', owner: 'mona', at: at(12, 9), unread: true },
 ];
 const stored = { conversations: { sort: 'name', group: 'person', everyone: true, people: ['mona'], unread: false, agents: [], rows: 'one' } };
 assert.deepEqual(sidebarView(stored, { admin: true }).conversations, { sort: 'name', group: 'person', then: 'none', rows: 'one', unread: false, agents: [], everyone: true, people: ['mona'], labels: [], folded: [] });
 const read = sidebarView(stored, { admin: false });
 assert.deepEqual(read.conversations, { sort: 'name', group: 'status', then: 'none', rows: 'one', unread: false, agents: [], everyone: false, people: [], labels: [], folded: [] });
 const arranged = arrangeConversations(chats, read, { now: new Date(2026, 10, 12, 9, 0), person: 'omar' });
 assert.deepEqual(shape(arranged), [['recent', ['own']]], 'the non-Administrator keeps their own list only');
 assert.equal(arranged.hidden, 1);
});

test('Pinned is on top in every combination of sort, group and filter (#3426)', () => {
 const extra = { agents: [{ id: 'lead', name: 'Lead' }, { id: 'ads', name: 'Ads' }], people: [{ id: 'me', name: 'Me' }], person: 'me' };
 for (const sort of ['activity', 'created', 'name']) for (const group of ['day', 'agent', 'person', 'project', 'none']) for (const unread of [false, true]) {
  const arranged = arrangeConversations(viewChats, viewWith({ sort, group, unread }), { now: new Date(2026, 10, 12, 9, 0), ...extra });
  const pins = arranged.groups.flatMap(one => one.items).map(item => !!item.pinned);
  assert.deepEqual(pins, [...pins].sort((a, b) => Number(b) - Number(a)), `${sort} ${group} ${unread}`);
  assert.equal(arranged.groups[0].key, 'pinned', `${sort} ${group} ${unread}`);
 }
});

test('A snoozed Conversation is hidden until its time, comes back at that time marked unread, and comes back early when its Agent ends a Turn (#3909)', () => {
 const at = (hour, minute = 0) => new Date(2026, 11, 16, hour, minute).toISOString();
 const readAt = at(7);
 const snoozedAt = at(9);
 const snoozedUntil = at(12);
 const before = settleSnooze({ at: at(8), readAt, snoozedAt, snoozedUntil, archived: false }, new Date(2026, 11, 16, 10, 0));
 assert.deepEqual([before.snoozed, before.unread], [true, false], 'hidden and not unread before the time');
 const hidden = arrangeConversations([{ id: 'snoozed', at: before.at, snoozedUntil: before.snoozedUntil }, { id: 'other', at: at(9, 30) }], defaultSidebarView, { now: new Date(2026, 11, 16, 10, 0) });
 assert.deepEqual(hidden.groups.map(group => [group.key, group.items.map(chat => chat.id)]), [['recent', ['other']]], 'it leaves the panel\'s groups');
 assert.deepEqual(hidden.snoozed.map(chat => chat.id), ['snoozed'], 'and sits in the Snoozed fold');
 assert.ok(sidebarChats(Array.from({ length: 25 }, (_, n) => ({ id: `c${n}`, at: new Date(Date.UTC(2026, 11, 4, 0, 60 - n)).toISOString(), archived: false, pinned: false, unread: false })).concat([{ id: 'snoozed', at: at(8), archived: false, pinned: false, unread: false, snoozedUntil }])).some(chat => chat.id === 'snoozed'), 'an older snoozed one stays in the fold beyond the twenty');
 const after = settleSnooze({ at: at(8), readAt, snoozedAt, snoozedUntil, archived: false }, new Date(2026, 11, 16, 12, 30));
 assert.equal(after.snoozed, false, 'not snoozed once the time passes');
 assert.equal(after.unread, true, 'back marked unread');
 assert.equal(after.at, snoozedUntil, 'at the time it returned, so it comes back at the top');
 const back = arrangeConversations([{ id: 'snoozed', at: after.at }, { id: 'other', at: at(11) }], defaultSidebarView, { now: new Date(2026, 11, 16, 12, 30) });
 assert.deepEqual(back.groups[0].items.map(chat => chat.id), ['snoozed', 'other'], 'back above newer activity');
 assert.equal(settleSnooze({ at: at(8), readAt: at(12, 10), snoozedAt, snoozedUntil, archived: false }, new Date(2026, 11, 16, 12, 30)).unread, false, 'read after it returned is no longer unread');
 // Its Agent ends a Turn at 9:45, after the snooze was set at 9:00 and before its 12:00 time.
 const early = settleSnooze({ at: at(9, 45), readAt, snoozedAt, snoozedUntil, archived: false }, new Date(2026, 11, 16, 10, 0));
 assert.deepEqual([early.snoozed, early.unread, early.at], [false, true, at(9, 45)], 'a Turn ending in it brings it back at once, unread');
 const earlyBack = arrangeConversations([{ id: 'early', at: early.at }, { id: 'other', at: at(9, 30) }], defaultSidebarView, { now: new Date(2026, 11, 16, 10, 0) });
 assert.deepEqual(earlyBack.groups[0].items.map(chat => chat.id), ['early', 'other'], 'the Turn\'s conversation is at the top');
});

test('Snooze presets are Later today in three hours, Tomorrow at 9:00 and Next week\'s first day at 9:00 (#3909)', () => {
 const now = new Date(2026, 11, 16, 12, 30); // Wednesday
 const us = snoozePresets(now, 'en-US');
 assert.deepEqual(us.map(preset => [preset.key, new Date(preset.at).getFullYear(), new Date(preset.at).getMonth(), new Date(preset.at).getDate(), new Date(preset.at).getHours(), new Date(preset.at).getMinutes()]), [
  ['laterToday', 2026, 11, 16, 15, 30],
  ['tomorrow', 2026, 11, 17, 9, 0],
  ['nextWeek', 2026, 11, 20, 9, 0],
 ]);
 const gb = snoozePresets(now, 'en-GB');
 assert.equal(new Date(gb[2].at).getDate(), 21, 'Monday in a Monday-first locale');
});

test('Group by label puts a Conversation under each of its labels, and Filter by labels keeps those under any chosen label (#3908)', () => {
 const at = (day, hour) => new Date(2026, 10, day, hour).toISOString();
 const labels = [{ id: 'client', name: 'Client', color: 'jade' }, { id: 'launch', name: 'Launch', color: 'sky' }];
 const chats = [
  { id: 'both', title: 'Both', at: at(12, 8), labels: [labels[0], labels[1]] },
  { id: 'client-only', title: 'Client only', at: at(12, 7), labels: [labels[0]] },
  { id: 'none', title: 'None', at: at(12, 6), labels: [] },
  { id: 'pin', title: 'Pinned', at: at(11, 8), pinned: true, labels: [] },
 ];
 const arrange = (conversations, extra = {}) => arrangeConversations(chats, viewWith({ group: 'label', ...conversations }), { now: new Date(2026, 10, 12, 9, 0), labels, ...extra });
 const grouped = arrange({});
 assert.deepEqual(shape(grouped), [['pinned', ['pin']], ['label:client', ['both', 'client-only']], ['label:launch', ['both']], ['label:', ['none']]], 'a Conversation under two labels is in both groups; Pinned stays first');
 assert.deepEqual(grouped.groups.map(group => group.color), [undefined, 'jade', 'sky', undefined]);
 const client = arrange({ labels: ['client'] });
 assert.deepEqual(shape(client), [['label:client', ['both', 'client-only']], ['label:launch', ['both']]], 'Filter by labels keeps the chosen label\'s, still in each of its label groups');
 assert.equal(client.hidden, 2, 'what the filter left out is counted');
 assert.deepEqual(shape(arrange({ labels: ['launch'] })), [['label:client', ['both']], ['label:launch', ['both']]]);
 assert.deepEqual(shape(arrange({ labels: ['client', 'launch'] })), [['label:client', ['both', 'client-only']], ['label:launch', ['both']]], 'and keeps any chosen label');
 assert.deepEqual(shape(arrange({ labels: ['client'], sort: 'name' })), [['label:client', ['both', 'client-only']], ['label:launch', ['both']]], 'the sort still orders each group');
 assert.equal(conversationsFiltered(viewWith({ labels: ['client'] })), true);
 assert.deepEqual(sidebarView({ conversations: { group: 'label', labels: ['client', 'client', '', 3] } }).conversations.labels, ['client'], 'a stored view keeps its labels list whole');
});

test('Then by groups each outer group again under a second group, across the pairs, with Pinned on top (#3910)', () => {
 const now = new Date(2026, 11, 16, 9, 0);
 const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
 const labels = [{ id: 'client', name: 'Client', color: 'jade' }, { id: 'launch', name: 'Launch', color: 'sky' }];
 const agents = [{ id: 'lead', name: 'Lead' }, { id: 'ads', name: 'Ads' }];
 const people = [{ id: 'me', name: 'Me' }, { id: 'mona', name: 'Mona' }];
 const projects = [{ key: 'ads p1', name: 'Launch' }];
 const unpinned = [
  { id: 'lead-today', title: 'Lead today', at: at(16, 8), agent: 'lead', owner: 'me', status: 'waiting', labels: [labels[0]] },
  { id: 'lead-yester', title: 'Lead yesterday', at: at(15, 8), agent: 'lead', owner: 'me', status: 'running', labels: [labels[0], labels[1]] },
  { id: 'ads-today', title: 'Ads today', at: at(16, 7), agent: 'ads', owner: 'mona', status: 'running', labels: [labels[1]] },
  { id: 'ads-old', title: 'Ads older', at: at(10, 8), agent: 'ads', owner: 'mona', status: 'idle', labels: [] },
 ];
 const pinned = { id: 'pin', title: 'Pinned', at: at(8, 8), agent: 'lead', owner: 'me', pinned: true, labels: [labels[0]] };
 const chats = [pinned, ...unpinned];
 const projectOf = id => id === 'lead-today' || id === 'ads-today' ? projects[0] : null;
 const view = conversations => sidebarView({ conversations: { everyone: true, ...conversations } }, { admin: true });
 const arrange = conversations => arrangeConversations(chats, view(conversations), { now, agents, people, person: 'me', projects, projectOf, labels });
 const unpinnedIds = unpinned.map(chat => chat.id).sort();

 // Every ordered pair of the six groups: Pinned stays one group on top, and each outer group holds only its inner groups.
 for (const first of ['day', 'status', 'label', 'agent', 'person', 'project']) for (const second of ['day', 'status', 'label', 'agent', 'person', 'project']) {
  if (first === second) continue;
  const label = `${first} then ${second}`;
  const whole = arrange({ group: first, then: second });
  // By status, what waits is above Pinned (#4434); the pinned one here does not wait.
  const arranged = { ...whole, groups: [...whole.groups].sort((a, b) => Number(b.key === 'pinned') - Number(a.key === 'pinned')) };
  assert.equal(whole.groups[first === 'status' ? 1 : 0].key, 'pinned', `${label}: Pinned's place`);
  assert.deepEqual(arranged.groups[0].items.map(chat => chat.id), ['pin'], `${label}: Pinned holds the pinned one`);
  assert.equal(arranged.groups[0].groups, undefined, `${label}: Pinned is not split again`);
  assert.ok(arranged.groups.length > 1, `${label}: the outer groups are drawn`);
  for (const outer of arranged.groups.slice(1)) {
   assert.ok(outer.groups?.length > 0, `${label}: ${outer.key} has inner groups`);
   assert.deepEqual(outer.items, [], `${label}: ${outer.key} holds its rows under its inner groups`);
   for (const inner of outer.groups) {
    assert.ok(inner.items.length > 0, `${label}: ${outer.key} inner ${inner.key} is not empty`);
    assert.ok(inner.items.every(chat => !chat.pinned), `${label}: no pinned row is under an inner group`);
   }
  }
  const seen = new Set(arranged.groups.slice(1).flatMap(outer => outer.groups.flatMap(inner => inner.items.map(chat => chat.id))));
  assert.deepEqual([...seen].sort(), unpinnedIds, `${label}: every unpinned Conversation is in its inner groups`);
  assert.equal(arranged.hidden, 0, `${label}: nothing is filtered out`);
 }

 const agentDay = arrange({ group: 'agent', then: 'day' });
 assert.deepEqual(agentDay.groups.map(outer => [outer.key, outer.groups?.map(inner => [inner.key, inner.items.map(chat => chat.id)])]), [
  ['pinned', undefined],
  ['agent:lead', [['today', ['lead-today']], ['yesterday', ['lead-yester']]]],
  ['agent:ads', [['today', ['ads-today']], ['thisMonth', ['ads-old']]]],
 ]);
 const dayAgent = arrange({ group: 'day', then: 'agent' });
 assert.deepEqual(dayAgent.groups.map(outer => [outer.key, outer.groups?.map(inner => [inner.key, inner.items.map(chat => chat.id)])]), [
  ['pinned', undefined],
  ['today', [['agent:lead', ['lead-today']], ['agent:ads', ['ads-today']]]],
  ['yesterday', [['agent:lead', ['lead-yester']]]],
  ['thisMonth', [['agent:ads', ['ads-old']]]],
 ]);
 const underNone = arrange({ group: 'none', then: 'agent' });
 assert.deepEqual(underNone.groups.map(outer => [outer.key, outer.groups?.map(inner => inner.key)]), [['pinned', undefined], ['all', ['agent:lead', 'agent:ads']]]);
});

test('a stored view keeps Then by and the folded inner groups, while Then by matching Group or Person is dropped (#3910)', () => {
 assert.equal(defaultSidebarView.conversations.then, 'none');
 assert.deepEqual(defaultSidebarView.conversations.folded, []);
 const kept = sidebarView({ conversations: { group: 'agent', then: 'day', folded: ['agent:lead>today', 'agent:ads>today', ''] } });
 assert.equal(kept.conversations.then, 'day');
 assert.deepEqual(kept.conversations.folded, ['agent:lead>today', 'agent:ads>today']);
 assert.equal(sidebarView({ conversations: { group: 'agent', then: 'agent' } }).conversations.then, 'none', 'Then by is never the first group');
 assert.equal(sidebarView({ conversations: { group: 'none', then: 'day' } }).conversations.then, 'day', 'Then by under no first group still groups the list');
 assert.equal(sidebarView({ conversations: { group: 'day', then: 'colour' } }).conversations.then, 'none', 'an unknown Then by is None');
 assert.equal(sidebarView({ conversations: { group: 'status', then: 'person' } }, { admin: true }).conversations.then, 'person', 'an Administrator keeps Then by Person');
 const read = sidebarView({ conversations: { group: 'status', then: 'person' } });
 assert.equal(read.conversations.then, 'none', 'a non-Administrator is read Then by Person dropped');
 const demoted = sidebarView({ conversations: { group: 'person', then: 'status' } });
 assert.deepEqual([demoted.conversations.group, demoted.conversations.then], ['status', 'none'], 'a demoted Group by Person falls back to by status, and drops Then by status with it');
});

test('Projects sort by their newest Conversation, by name, or by the person\'s own order, and filter by Agent (#3426)', () => {
 const projects = [{ key: 'ads p1', agent: 'ads', name: 'Launch' }, { key: 'lead p2', agent: 'lead', name: 'brand' }, { key: 'ads p3', agent: 'ads', name: 'Copy' }];
 const activity = { 'ads p1': '2026-11-10T00:00:00Z', 'ads p3': '2026-11-12T00:00:00Z' };
 const keys = (sort, extra = {}) => arrangeProjects(projects, sidebarView({ projects: { sort, ...extra } }), activity).shown.map(project => project.key);
 assert.deepEqual(keys('activity'), ['ads p3', 'ads p1', 'lead p2'], 'one with no Conversation listed goes last');
 assert.deepEqual(keys('name'), ['lead p2', 'ads p3', 'ads p1'], 'by name, whatever the case');
 assert.deepEqual(keys('manual', { order: ['ads p3', 'gone p9', 'lead p2'] }), ['ads p3', 'lead p2', 'ads p1'], 'one the person never placed goes last; one gone is passed over');
 const ads = arrangeProjects(projects, sidebarView({ projects: { agents: ['ads'] } }), activity);
 assert.deepEqual(ads.shown.map(project => project.key), ['ads p3', 'ads p1']);
 assert.equal(ads.hidden, 1);
 assert.equal(projectsFiltered(sidebarView({ projects: { agents: ['ads'] } })), true);
 assert.equal(projectsFiltered(defaultSidebarView), false);
});

test('a project moved by hand lands where it was dropped or one place up or down, and the order is kept (#3426)', () => {
 const shown = ['a', 'b', 'c', 'd'];
 assert.deepEqual(moveTo(shown, 'd', 1), ['a', 'd', 'b', 'c']);
 assert.deepEqual(moveTo(shown, 'a', 3), ['b', 'c', 'd', 'a']);
 assert.deepEqual(moveBy(shown, 'b', -1), ['b', 'a', 'c', 'd']);
 assert.deepEqual(moveBy(shown, 'a', -1), shown, 'the first goes no higher');
 assert.deepEqual(moveBy(shown, 'd', 1), shown, 'the last goes no lower');
 assert.deepEqual(moveTo(shown, 'x', 0), shown, 'one not listed moves nothing');
});

test('a stored view is read whole: an unknown or wrong choice is the default\'s, and every section is in the order once (#3426)', () => {
 assert.deepEqual(sidebarView(null), defaultSidebarView);
 assert.deepEqual(sidebarView('nonsense'), defaultSidebarView);
 assert.deepEqual(sidebarView({ conversations: { sort: 'size', group: 'colour', unread: 'yes', agents: 'lead', everyone: 'yes', people: 'mona', labels: 'l1' } }).conversations, defaultSidebarView.conversations);
 const read = sidebarView({ conversations: { sort: 'name', group: 'agent', unread: true, agents: ['lead', 'lead', 3, ''], everyone: true, people: ['mona', 'mona', 3, ''] },
  projects: { sort: 'manual', order: ['ads p1'], agents: ['ads'] },
  sections: { order: ['more', 'conversations', 'bogus', 'more'], hidden: ['addons', 'bogus'], folded: ['agents', 'addons'] } }, { admin: true });
 assert.deepEqual(read.conversations, { sort: 'name', group: 'agent', then: 'none', rows: 'two', unread: true, agents: ['lead'], everyone: true, people: ['mona'], labels: [], folded: [] });
 assert.deepEqual(read.projects, { sort: 'manual', agents: ['ads'], order: ['ads p1'] });
 assert.deepEqual(read.sections.order, ['addons', 'agents', 'projects', 'more', 'conversations'], 'a missing section where the default has it');
 assert.deepEqual(read.sections.hidden, ['addons']);
 assert.deepEqual(read.sections.folded, ['agents'], 'Add-ons has no head to fold under');
 assert.deepEqual(sidebarSections, ['addons', 'agents', 'projects', 'conversations', 'more']);
 assert.ok(sidebarView({ projects: { order: Array.from({ length: 900 }, (_, n) => `p${n}`) } }).projects.order.length <= 200, 'a stored view stays small');
});

test('a computer and a phone each keep whether the Agents are names or faces, and a phone starts with the faces (#4436)', () => {
 const start = sidebarView(null);
 assert.deepEqual([agentsByName(start, false), agentsByName(start, true)], [true, false]);
 const phone = sidebarView(toggleAgentNames(start, true));
 assert.deepEqual([agentsByName(phone, false), agentsByName(phone, true)], [true, true], 'the phone opened its names');
 const both = sidebarView(toggleAgentNames(phone, false));
 assert.deepEqual([agentsByName(both, false), agentsByName(both, true)], [false, true], 'the computer folded to faces');
 assert.deepEqual(toggleAgentNames(toggleAgentNames(both, false), true), start);
});

test('one Agent alone is never left behind "1 more" (#5174)', () => {
 const some = count => Array.from({ length: count }, (_, at) => at);
 assert.deepEqual(firstAgents(some(15), at => at !== 11), some(15));
 assert.deepEqual(firstAgents(some(15), at => at !== 11 && at !== 3), some(15).filter(at => at !== 11 && at !== 3));
});

test('up to eight Agents all show; of more, six do, and every busy one whatever their number (#4436)', () => {
 const some = count => Array.from({ length: count }, (_, at) => at);
 assert.deepEqual(firstAgents(some(8), () => false), some(8));
 assert.deepEqual(firstAgents(some(9), () => false), some(6));
 assert.deepEqual(firstAgents(some(18), at => at === 12 || at === 17), [0, 1, 2, 3, 12, 17], 'in their own order');
 assert.deepEqual(firstAgents(some(18), at => at >= 10), some(18).slice(10));
});

test('the Agents a person works with are the three of their newest chats, each once, and only ones the list holds (#5248)', () => {
 const chat = (agent, day) => ({ agent, at: `2026-12-0${day}T09:00:00Z` });
 const chats = [chat('copy', 2), chat('ads', 7), chat('gone', 8), chat('ads', 6), chat('seo', 5), chat('lead', 4), { at: '2026-12-09T09:00:00Z' }];
 assert.deepEqual([...lastUsedAgents(['lead', 'ads', 'copy', 'seo'], chats)], ['ads', 'seo', 'lead']);
 assert.deepEqual([...lastUsedAgents(['lead'], [])], []);
});

test('More and Conversations, which both open Customize, are never hidden together: More comes back (#3426)', () => {
 assert.deepEqual(sidebarView({ sections: { hidden: ['more', 'conversations', 'agents'] } }).sections.hidden, ['conversations', 'agents']);
 assert.deepEqual(sidebarView({ sections: { hidden: ['more'] } }).sections.hidden, ['more']);
});

test('every view the sidebar keeps fits what public.sidebar_views stores, however long its lists and names (#3426)', async () => {
 const { readFileSync } = await import('node:fs');
 const most = Number(/octet_length\(view::text\) <= (\d+)/.exec(readFileSync(new URL('../supabase/migrations/20270714034260_sidebar_views.sql', import.meta.url), 'utf8'))?.[1]);
 // The bytes of a view as jsonb writes it: its JSON in UTF-8, and a space after each `:` and `,` between its parts.
 const separators = value => Array.isArray(value) ? Math.max(0, value.length - 1) + value.reduce((sum, item) => sum + separators(item), 0)
  : value && typeof value === 'object' ? Object.keys(value).length * 2 - 1 + Object.values(value).reduce((sum, item) => sum + separators(item), 0) : 0;
 const stored = view => Buffer.byteLength(JSON.stringify(view)) + separators(view);
 // The longest each list holds, of the longest names, each a character jsonb writes as six bytes.
 const longest = n => Array.from({ length: 900 }, (_, index) => `${String(index).padStart(4, '0')}${'\u0001'.repeat(195)}${n}`);
 const view = sidebarView({ conversations: { agents: longest('a'), people: longest('d'), labels: longest('e') }, projects: { agents: longest('b'), order: longest('c') } }, { admin: true });
 assert.ok(stored(view) <= most, `${stored(view)} bytes, at most ${most}`);
 assert.ok(view.projects.order.length > 0 && view.conversations.agents.length > 0 && view.conversations.people.length > 0 && view.conversations.labels.length > 0 && view.projects.agents.length > 0, 'each list keeps what fits');
 // A view of the size people make is kept whole: 200 Agents in each filter and 200 projects in a hand-made order.
 const real = sidebarView({ conversations: { agents: Array.from({ length: 200 }, (_, n) => uuid(n)), people: Array.from({ length: 200 }, (_, n) => uuid(n + 600)), labels: Array.from({ length: 200 }, (_, n) => uuid(n + 800)) }, projects: { agents: Array.from({ length: 200 }, (_, n) => uuid(n + 200)), order: Array.from({ length: 200 }, (_, n) => `${uuid(n)} ${uuid(n + 400)}`) } }, { admin: true });
 assert.deepEqual([real.conversations.agents.length, real.conversations.people.length, real.conversations.labels.length, real.projects.agents.length, real.projects.order.length], [200, 200, 200, 200, 200]);
 assert.ok(stored(real) <= most);
});


// #3911: saved views of the Conversations panel live in the person's sidebar view, hold every arrangement choice under a
// name, apply the rest when a stored label or person is gone, and cap at 20.
test('a saved view holds and applies every Conversations choice, under a name, and at most 20 are kept (#3911)', () => {
 const base = sidebarView({ conversations: { sort: 'activity', group: 'day', rows: 'one' } });
 let view = sidebarView({ ...base, conversations: { sort: 'name', group: 'label', then: 'status', rows: 'two', unread: true, agents: ['ads'], everyone: true, people: ['omar'], labels: ['client'] } }, { admin: true });
 view = addSavedView(view, '  By   client  ', 'v1');
 assert.deepEqual(view.saved, [{ id: 'v1', name: 'By client', conversations: { sort: 'name', group: 'label', then: 'status', rows: 'two', unread: true, agents: ['ads'], everyone: true, people: ['omar'], labels: ['client'] } }]);
 view = sidebarView({ ...view, conversations: { ...view.conversations, sort: 'created', group: 'agent', then: 'none', rows: 'one', unread: false, agents: ['lead'], everyone: false, people: [], labels: [] } }, { admin: true });
 view = addSavedView(view, 'Lead alone', 'v2');
 assert.equal(view.saved.length, 2);
 const applied = applySavedView(view, 'v1');
 assert.deepEqual(applied.conversations, { sort: 'name', group: 'label', then: 'status', rows: 'two', unread: true, agents: ['ads'], everyone: true, people: ['omar'], labels: ['client'], folded: [] });
 assert.deepEqual(view.saved.map(one => one.name), ['By client', 'Lead alone'], 'the stored view keeps both');
 view = sidebarView({ ...view, conversations: { ...view.conversations, sort: 'name', group: 'status', rows: 'two', unread: true, agents: ['lead'], labels: ['client'] } }, { admin: true });
 view = updateSavedView(view, 'v2');
 assert.deepEqual(view.saved[1].conversations, { sort: 'name', group: 'status', then: 'none', rows: 'two', unread: true, agents: ['lead'], everyone: false, people: [], labels: ['client'] }, 'update saves the current choices under the same name');
 view = renameSavedView(view, 'v2', 'Waiting');
 assert.deepEqual(view.saved.map(one => [one.id, one.name]), [['v1', 'By client'], ['v2', 'Waiting']]);
 view = removeSavedView(view, 'v1');
 assert.deepEqual(view.saved.map(one => one.id), ['v2'], 'delete leaves the other view');
 // At most 20 saved views: the 21st change does nothing.
 for (let n = 2; n <= savedViewMost; n++) view = addSavedView(view, `View ${n}`, `v${n + 1}`);
 assert.equal(view.saved.length, savedViewMost);
 assert.equal(addSavedView(view, 'One more', 'extra').saved.length, savedViewMost);
 assert.deepEqual(sidebarView({ saved: view.saved.concat({ id: 'v22', name: 'Extra', conversations: {} }) }).saved.length, savedViewMost, 'a stored view keeps at most 20');
});

test('a stored saved view naming a label or person that is gone applies the rest (#3911)', () => {
 const view = sidebarView({ conversations: { sort: 'activity', group: 'day', rows: 'one' }, saved: [
  { id: 'v1', name: 'Client launch', conversations: { sort: 'created', group: 'label', then: 'status', rows: 'two', unread: true, agents: ['ads'], everyone: false, people: ['gina', 'omar'], labels: ['gone', 'client'] } },
 ] }, { admin: true });
 const applied = applySavedView(view, 'v1', { people: ['omar'], labels: ['client'] });
 assert.deepEqual(applied.conversations, { sort: 'created', group: 'label', then: 'status', rows: 'two', unread: true, agents: ['ads'], everyone: false, people: ['omar'], labels: ['client'], folded: [] }, 'the gone person and label are left out and the rest applies');
 assert.deepEqual(applySavedView(view, 'v1', { people: ['omar'], labels: [] }).conversations, { ...applied.conversations, labels: [] }, 'a filter whose label is gone becomes no label filter, the rest staying');
 assert.equal(applySavedView(view, 'missing', { people: ['omar'], labels: ['client'] }), view, 'an unknown saved view changes nothing');
});

test('a saved view drops Administrator-only person choices for anyone else, and malformed saved entries are dropped (#3911)', () => {
 const stored = { saved: [
  { id: 'v1', name: 'People', conversations: { group: 'person', then: 'day', everyone: true, people: ['mona'], sort: 'name' } },
  { id: 'v1', name: 'Duplicate id', conversations: {} },
  { id: '', name: 'No id', conversations: {} },
  { id: 'v2', name: '', conversations: {} },
  { id: 'v3', name: 'Bad choices', conversations: { group: 'colour' } },
  'not an object',
 ] };
 const admin = sidebarView(stored, { admin: true });
 assert.deepEqual(admin.saved.map(one => one.id), ['v1', 'v3']);
 assert.deepEqual(admin.saved[0].conversations, { sort: 'name', group: 'person', then: 'day', rows: 'two', unread: false, agents: [], everyone: true, people: ['mona'], labels: [] });
 const member = sidebarView(stored, { admin: false });
 assert.deepEqual(member.saved[0].conversations, { sort: 'name', group: 'status', then: 'day', rows: 'two', unread: false, agents: [], everyone: false, people: [], labels: [] }, 'a demoted Administrator\'s saved People view reads as the default arrangement');
});

test('a snooze set to its last activity, as Undo sets it, puts a Conversation back as it was, whatever had brought it there (#4435)', () => {
 const now = new Date(2026, 11, 16, 13, 0), at = (hour, minute = 0) => new Date(2026, 11, 16, hour, minute).toISOString();
 for (const [what, was] of [
  ['never snoozed, unread', { at: at(8), readAt: at(7), archived: false }],
  ['never snoozed, read', { at: at(8), readAt: at(9), archived: false }],
  ['marked unread', { at: at(8), readAt: null, archived: false }],
  ['back by its time', { at: at(8), readAt: at(9), snoozedAt: at(10), snoozedUntil: at(12), archived: false }],
  ['back early, by a Turn', { at: at(11), readAt: at(9), snoozedAt: at(10), snoozedUntil: at(20), archived: false }],
 ]) {
  const before = settleSnooze(was, now);
  assert.equal(before.snoozed, false, what);
  assert.equal(settleSnooze({ ...was, snoozedAt: at(13), snoozedUntil: at(23) }, now).snoozed, true, what);
  assert.deepEqual(settleSnooze({ ...was, snoozedAt: at(13), snoozedUntil: before.at }, now), before, what);
 }
});
