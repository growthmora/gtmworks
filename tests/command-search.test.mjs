import test from 'node:test';
import assert from 'node:assert/strict';
import { boxEntries, workEntries, findInBox, firstChoice, fromMatch, keepRecent, matchSpan, recentEntries } from '../lib/command-search.mjs';
import { i18n, messages } from '../lib/i18n.mjs';

const entry = (group, name) => ({ group, id: `${group}:${name}`, name });

test('every word typed must start a word of the name, in any order and letter case', () => {
 const entries = [entry('conversations', 'Launch-week report'), entry('conversations', 'Relaunch plan'), entry('views', 'Kanban board')];
 assert.deepEqual(findInBox(entries, 'LAUNCH').items.map(item => item.name), ['Launch-week report']);
 assert.deepEqual(findInBox(entries, 'rep week').items.map(item => item.name), ['Launch-week report']);
 assert.deepEqual(findInBox(entries, 'board kan').items.map(item => item.name), ['Kanban board']);
 assert.deepEqual(findInBox(entries, 'aunch').items, []);
});

test('results come in four groups in a fixed order, Conversations, Views, Actions, Settings, up to four in each', () => {
 const entries = [entry('settings', 'Plan settings'), entry('actions', 'Plan a card'), ...[1, 2, 3, 4, 5].map(n => entry('conversations', `Plan ${n}`)), entry('views', 'Plan board')];
 const found = findInBox(entries, 'plan');
 assert.deepEqual(found.groups.map(({ group, items }) => [group, items.map(item => item.name)]), [
  ['conversations', ['Plan 1', 'Plan 2', 'Plan 3', 'Plan 4']],
  ['views', ['Plan board']],
  ['actions', ['Plan a card']],
  ['settings', ['Plan settings']],
 ]);
 assert.deepEqual(found.items.map(item => item.name), ['Plan 1', 'Plan 2', 'Plan 3', 'Plan 4', 'Plan board', 'Plan a card', 'Plan settings']);
 assert.deepEqual(findInBox(entries, 'board').groups.map(({ group }) => group), ['views']);
});

test('Arabic is found with its marks, tatweel and hamza seats aside', () => {
 const entries = [entry('conversations', 'مُــهمّة إعلانات ديسمبر')];
 assert.equal(findInBox(entries, 'اعلانات').items.length, 1);
 assert.equal(findInBox(entries, 'مهمة دي').items.length, 1);
 assert.equal(findInBox(entries, 'لانات').items.length, 0);
});

test('an Arabic word is found after its article, and the mark leaves the article out', () => {
 const entries = [entry('tasks', 'خطة الإعلانات')];
 assert.equal(findInBox(entries, 'اعلانات').items.length, 1);
 assert.equal(findInBox(entries, 'الاعلانات').items.length, 1);
 assert.deepEqual(matchSpan('خطة الإعلانات', 'اعلانات'), [6, 13]);
 assert.deepEqual(matchSpan('خطة الإعلانات', 'الاعلانات'), [4, 13]);
});

test('the part of a name a word matched is found in the name as written, for its mark', () => {
 assert.deepEqual(matchSpan('Launch-week report', 'WEEK'), [7, 11]);
 assert.deepEqual(matchSpan('Launch-week report', 'eek'), null);
 // A letter written in two UTF-16 units (an emoji) keeps every later place where it stands.
 assert.deepEqual(matchSpan('🚀 Launch', 'launch'), [3, 9]);
 assert.deepEqual(matchSpan('Launch 🚀', '🚀'), [7, 9]);
 assert.deepEqual(matchSpan('Launch-week report', ''), null);
 // Marks and tatweel inside the matched word are part of it.
 assert.deepEqual(matchSpan('مُــهمّة إعلانات', 'مهمة'), [0, 8]);
 assert.deepEqual(matchSpan('مُــهمّة إعلانات', 'اعلا'), [9, 13]);
});

// The words are the message keys, so a test reads which entry is offered.
const t = (key, ...values) => values.length ? `${key}(${values.join(',')})` : key;
const agents = [{ id: 'lead', name: 'Lead', main: true }, { id: 'mira', name: 'Mira', main: false }];
const offered = (role, writer, installOwner = false) => boxEntries({ slug: 'acme', role, writer, installOwner, agents, t });
const named = (entries, group) => entries.filter(entry => entry.group === group).map(entry => entry.name);

test('an Administrator is offered every view, the Agents, the writing actions and every setting the Role opens', () => {
 const entries = offered('owner', true, true);
 // #3701: the rail's places first, then what its More holds.
 assert.deepEqual(named(entries, 'views'), ['chats', 'teamAgents', 'work', 'inbox', 'numbers', 'kanbanBoard', 'workWhiteboards', 'allConversations', 'activityLog', 'home', 'library', 'Lead', 'Mira']);
 assert.deepEqual(named(entries, 'actions'), ['newChat', 'newCard', 'plusCommandAgent', 'searchInviteMember']);
 assert.ok(named(entries, 'settings').includes('settingsToolKeys'));
 assert.ok(named(entries, 'settings').includes('settingsBackup'));
 // The install owner's Engine logs and system is a Settings section now (#3707), so the box finds it.
 assert.ok(named(entries, 'settings').includes('settingsEngineDashboard'));
 assert.equal(entries.find(entry=>entry.id==='setting:hermes')?.href, '/c/acme/settings?section=hermes');
 const where = Object.fromEntries(entries.map(entry => [entry.name, entry.href]));
 assert.equal(where.kanbanBoard, '/c/acme/work/kanban');
 assert.equal(where.Mira, '/c/acme/chat/mira');
 assert.equal(where.newChat, '/c/acme/chat');
 assert.equal(where.plusCommandAgent, '/c/acme/chat?new=agent');
 assert.equal(where.settingsToolKeys, '/c/acme/settings?section=tools');
 // #1551: an Agent answers to its name, as the wish asked; #2063: its Tools and skills does too.
 assert.deepEqual(findInBox(entries, 'mira').items.map(entry => entry.id), ['agent:mira', 'setting:agent-tools:mira']);
 assert.deepEqual(findInBox(entries, 'lead').items.map(entry => entry.id), ['agent:lead', 'setting:agent-tools:lead']);
});

// #917: Backup is the install owner's alone, whatever their Role, so an Administrator who is not the install owner is
// offered none while a Contributor who is the install owner is.
test('Backup is offered to the install owner alone, whatever their Role', () => {
 const entries = offered('owner', true);
 assert.ok(!named(entries, 'settings').includes('settingsBackup'));
 assert.ok(named(entries, 'settings').includes('settingsToolKeys'));
 assert.ok(offered('owner', true, true).some(entry => entry.id === 'setting:backup'));
 assert.ok(offered('contributor', true, true).some(entry => entry.id === 'setting:backup'));
 assert.ok(!named(offered('contributor', true), 'settings').includes('settingsBackup'));
});

test('a Contributor is offered no Administrator setting and no Administrator action', () => {
 const entries = offered('contributor', true);
 assert.deepEqual(named(entries, 'actions'), ['newChat', 'newCard']);
 for (const only of ['settingsToolKeys', 'settingsBackup', 'usage', 'settingsVoicePage']) assert.ok(!named(entries, 'settings').includes(only), only);
 assert.ok(named(entries, 'settings').includes('settingsAccount'));
});

test('a Viewer is offered no writing action, and only the settings a Viewer opens', () => {
 const entries = offered('viewer', false);
 assert.deepEqual(named(entries, 'actions'), []);
 assert.deepEqual(named(entries, 'settings'), ['searchAgentTools(Lead)', 'searchAgentTools(Mira)', 'members', 'settingsLines', 'agents', 'settingsProfile', 'settingsAccount', 'settingsAboutApp']);
 assert.ok(named(entries, 'views').includes('home'));
});

test('a Member whose Role writes but who may not write a Conversation is not offered a new one', () => {
 assert.deepEqual(named(offered('contributor', false), 'actions'), ['newCard']);
});

// #1552: the one search box finds a setting by what it does too, and by its group's name,
// as Settings' own search does.
test('a setting answers to what it does, beside its name', () => {
 const entries = boxEntries({ slug: 'acme', role: 'owner', writer: true, agents, t: key => messages[key] });
 for (const word of ['hide', 'show', 'who can see', 'visible', 'access', 'permission', 'private', 'invite members'])
  assert.ok(findInBox(entries, word).items.some(item => item.id === 'setting:members'), word);
 assert.ok(findInBox(entries, 'company').items.some(item => item.id === 'setting:members'));
});

// #2063: each Agent the box lists answers with its Settings page's Tools and skills group, under Settings and the main
// Agent first, for every Role that sees it; an Agent the reader does not see is never offered.
test('an Agent\'s Tools and skills is offered to every Role, the main Agent first', () => {
 for (const [role, writer] of [['owner', true], ['manager', true], ['contributor', true], ['viewer', false]]) {
  const entries = boxEntries({ slug: 'acme', role, writer, agents, t: i18n('en').t });
  assert.deepEqual(findInBox(entries, 'skills').groups.find(({ group }) => group === 'settings')?.items.slice(0, 2).map(item => item.id),
   ['setting:agent-tools:lead', 'setting:agent-tools:mira'], role);
  const lead = entries.find(entry => entry.id === 'setting:agent-tools:lead');
  assert.equal(lead.group, 'settings');
  assert.equal(lead.href, '/c/acme/agents/lead/tools#set-h-tools');
  assert.equal(lead.line, 'Agents');
 }
 const onlyLead = boxEntries({ slug: 'acme', role: 'owner', writer: true, agents: [agents[0]], t: i18n('en').t });
 assert.ok(!onlyLead.some(entry => entry.id === 'setting:agent-tools:mira'));
});

test('an Agent\'s Tools and skills is found by "skill", "skills", "tool", "tools", "tools and skills" and the Agent\'s name', () => {
 const entries = boxEntries({ slug: 'acme', role: 'owner', writer: true, agents, t: i18n('en').t });
 for (const word of ['skill', 'skills', 'tool', 'tools', 'tools and skills', 'lead skills'])
  assert.ok(findInBox(entries, word).items.some(item => item.id === 'setting:agent-tools:lead'), word);
 assert.ok(findInBox(entries, 'mira tools').items.some(item => item.id === 'setting:agent-tools:mira'));
 // A word that starts no word of the name is not found.
 assert.ok(!findInBox(entries, 'kill').items.some(item => item.id === 'setting:agent-tools:lead'));
});

test('an Agent\'s Tools and skills is named and placed in the catalogue', () => {
 const tools = boxEntries({ slug: 'acme', role: 'owner', writer: true, agents, t: i18n().t }).find(entry => entry.id === 'setting:agent-tools:lead');
 assert.equal(tools.name, 'Tools and skills of Lead');
 assert.equal(tools.line, 'Agents');
});

test('with five Agents the Settings group keeps four, the main Agent first', () => {
 const many = [{ id: 'a0', name: 'Lead', main: true }, ...[1, 2, 3, 4].map(n => ({ id: `a${n}`, name: `Agent ${n}`, main: false }))];
 const items = findInBox(boxEntries({ slug: 'acme', role: 'owner', writer: true, agents: many, t: i18n('en').t }), 'skills').groups.find(({ group }) => group === 'settings').items;
 assert.deepEqual(items.map(item => item.id), ['setting:agent-tools:a0', 'setting:agent-tools:a1', 'setting:agent-tools:a2', 'setting:agent-tools:a3']);
});

test('the box opens no Skills page and names no entry "Skills"', () => {
 const entries = boxEntries({ slug: 'acme', role: 'owner', writer: true, agents, t: i18n('en').t });
 assert.ok(entries.every(entry => !entry.href.split(/[?#]/)[0].endsWith('/skills')));
 assert.ok(entries.every(entry => entry.name !== 'Skills'));
});

test('Recent holds the three opened last, the latest first, and drops what the Role no longer opens', () => {
 const conversation = { group: 'conversations', id: 'conversation:c1', name: 'Launch-week report', href: '/c/acme/conversations/c1' };
 const tools = offered('owner', true).find(entry => entry.id === 'setting:tools');
 const board = offered('owner', true).find(entry => entry.id === 'view:work/kanban');
 const newCard = offered('owner', true).find(entry => entry.id === 'action:new-card');
 let kept = [];
 for (const entry of [conversation, tools, board, conversation, newCard]) kept = keepRecent(kept, entry);
 assert.deepEqual(kept.map(entry => entry.id), ['action:new-card', 'conversation:c1', 'view:work/kanban']);
 // A Contributor's pool has no Tool keys: a Recent row of it, kept from another Role, is not shown.
 const asOwner = keepRecent(keepRecent([], board), tools);
 assert.deepEqual(recentEntries(asOwner, offered('contributor', true)).map(entry => entry.id), ['view:work/kanban']);
 // What is shown is the pool's own entry, in today's words: a kept Conversation too, from today's read of the person's
 // own, and none while that read does not hold it (gone, no longer theirs, or not read).
 assert.equal(recentEntries([{ ...board, name: 'Old name' }, conversation], offered('owner', true))[0].name, 'kanbanBoard');
 assert.deepEqual(recentEntries([conversation], offered('owner', true)), []);
 assert.equal(recentEntries([conversation], [{ ...conversation, name: 'Launch-week report, final' }, ...offered('owner', true)])[0].name, 'Launch-week report, final');
 // Anything else kept in the browser is not an entry.
 assert.deepEqual(recentEntries([null, 3, { id: 'conversation:x' }, { group: 'conversations', id: 'conversation:y', name: 'Y', href: 'https://elsewhere.example' }], []), []);
});

// #3075 (Omar's yes, decision 0192): the Apps of Connect apps, which every Member reads, and the ready-made roles, which
// only the Owner adds, are found by name; "meta" leads to the Meta Ads App and the Meta ads manager role.
const roles = [{ id: 'meta', name: 'Meta ads manager', words: 'Meta ads manager Reach' }, { id: 'writer', name: 'SEO content writer', words: 'SEO content writer' }];
test('"meta" finds the Meta Ads App and, for the Owner, the Meta ads manager role, each opening where it is added', () => {
 const entries = boxEntries({ slug: 'acme', role: 'owner', writer: true, agents: [], roles, t: key => key });
 const found = findInBox(entries, 'meta');
 assert.deepEqual(found.groups.map(({ group }) => group), ['apps', 'roles']);
 assert.ok(found.items.some(item => item.name === 'Meta Ads' && item.app === 'meta-ads'));
 assert.deepEqual(found.items.filter(item => item.group === 'roles').map(item => [item.name, item.href]), [['Meta ads manager', '/c/acme/chat?new=ready&role=meta']]);
 assert.deepEqual(findInBox(entries, 'ads').groups.map(({ group }) => group), ['apps', 'roles'], '"ads" leads to both');
 assert.deepEqual(findInBox(entries, 'reach').items.map(item => item.id), ['role:meta'], 'a role answers to its title too');
});
// #3028 review: an App an Owner added to Connect apps is one of its Apps too, found by its name and opening Connect apps
// on it; one of the same key as a catalogue App is that App once.
test('an App an Owner added is found by its name, beside the catalogue\'s, each once', () => {
 const entries = boxEntries({ slug: 'acme', role: 'manager', writer: true, agents: [], roles, added: [{ key: 'sales-crm', name: 'Sales CRM' }, { key: 'meta-ads', name: 'Meta Ads' }], t: key => key });
 assert.deepEqual(findInBox(entries, 'crm').items.map(item => [item.name, item.app, item.group]), [['Sales CRM', 'sales-crm', 'apps']]);
 assert.equal(named(entries, 'apps').filter(name => name === 'Meta Ads').length, 1);
});
test('a Member who is not the Owner is offered the Apps and no ready-made role', () => {
 const entries = boxEntries({ slug: 'acme', role: 'manager', writer: true, agents: [], roles, t: key => key });
 assert.ok(named(entries, 'apps').includes('Meta Ads'));
 assert.deepEqual(named(entries, 'roles'), []);
});

test('the box finds the work and the people, each opening where it lives (#3701, CRITIQUE Fix 5)', () => {
 const { t } = i18n('en');
 const entries = workEntries({ slug: 'acme', t,
  kanban: [{ slug: 'launch', name: 'Launch' }], tasks: [{ id: 't_1', title: 'Weekly report', board: { slug: 'launch', name: 'Launch' } }],
  planBoards: [{ id: 'b1', name: 'Content calendar' }], planCards: [{ id: 'c1', name: 'December email', list: { name: 'Brief' }, board: { name: 'Content calendar' } }],
  people: [{ id: 'p2', name: 'Mona', role: 'manager' }] });
 const where = Object.fromEntries(entries.map(entry => [entry.id, [entry.group, entry.href, entry.line]]));
 assert.deepEqual(where['task:t_1'], ['tasks', '/c/acme/work/kanban?card=t_1&board=launch', 'Launch']);
 assert.deepEqual(where['kanban:launch'], ['boards', '/c/acme/work/kanban?board=launch', t('kanbanBoard')]);
 assert.deepEqual(where['plan-board:b1'], ['boards', '/c/acme/plan/b/b1', t('planBoard')]);
 assert.deepEqual(where['plan-card:c1'], ['cards', '/c/acme/plan/c/c1', 'Brief · Content calendar']);
 // An archived Task comes after those on the boards, says so, and is offered once when it was archived a moment ago (#5276).
 const put = workEntries({ slug: 'acme', t, tasks: [{ id: 't_1', title: 'Report of June', board: { slug: 'launch', name: 'Launch' } }, { id: 't_2', title: 'Report of July' }],
  archived: [{ id: 't_1', title: 'Report of June', board: { slug: 'launch', name: 'Launch' } }] });
 assert.deepEqual(findInBox(put, 'report').items.map(({ id, line, href }) => [id, line, href]),
  [['task:t_2', '', '/c/acme/work/kanban?card=t_2'], ['task:t_1', 'Archived · Launch', '/c/acme/work/kanban?card=t_1&board=launch']]);
 // An archived Plan card says so too, before its list and its board (#5304).
 assert.equal(workEntries({ slug: 'acme', t, planCards: [{ id: 'c2', name: 'Spring brief', archived: true, list: { name: 'Done' }, board: { name: 'Content calendar' } }] })[0].line, 'Archived · Done · Content calendar');
 // A person opens their own row in Settings › Members, and answers to their Role as well as their name.
 assert.deepEqual(where['person:p2'], ['people', '/c/acme/settings?section=members#member-p2', 'Manager']);
 assert.deepEqual(findInBox(entries, 'manager').items.map(entry => entry.id), ['person:p2']);
 assert.deepEqual(findInBox(entries, 'week').groups.map(group => group.group), ['tasks']);
 // The Plan board is a page only where the Company has it on.
 assert.ok(!boxEntries({ slug: 'acme', role: 'viewer', writer: false, agents: [], t }).some(entry => entry.id === 'view:plan'));
 assert.ok(boxEntries({ slug: 'acme', role: 'viewer', writer: false, plan: true, agents: [], t }).some(entry => entry.id === 'view:plan'));
});

// #3994: Members answers to "people", "team" and "members", for every Role that may open it.
test('Members, the people page, is found by "people", "team" and "members"', () => {
 const { t } = i18n('en');
 for (const role of ['owner', 'manager', 'contributor', 'viewer']) {
  const entries = boxEntries({ slug: 'acme', role, writer: role !== 'viewer', agents, t });
  for (const word of ['people', 'team', 'members'])
   assert.deepEqual(findInBox(entries, word).items.filter(item => item.id === 'setting:members').map(item => item.name), ['Members'], `${role}: ${word}`);
 }
});

test('the row highlighted first is the name typed whole, else the first name, and a message only where no name is (#5174)', () => {
 const items = [{ group: 'conversations', name: 'Copywriter brief for July' }, { group: 'messages', name: 'Weekly plan' }, { group: 'views', name: 'Copywriter' }, { group: 'settings', name: 'Copywriter’s tools and skills' }];
 assert.equal(firstChoice(items, ' copywriter ')?.group, 'views');
 assert.equal(firstChoice(items, 'copy')?.group, 'conversations');
 assert.equal(firstChoice(items.slice(1), 'copy')?.group, 'views');
 assert.equal(firstChoice(items.slice(1, 2), 'copy')?.group, 'messages');
 assert.equal(firstChoice([{ group: 'messages', name: 'أحمد' }, { group: 'people', name: 'أحمد' }], 'احمد')?.group, 'people');
 assert.equal(firstChoice([], 'copy'), undefined);
});

test('a word inside a Task\'s or a card\'s title, or of a setting\'s other words, leaves the highlight to the first message (#5193)', () => {
 const message = { group: 'messages', name: 'Last week’s ad spend' }, task = { group: 'tasks', name: 'Pause the weaker carousel' }, card = { group: 'cards', name: 'أول كاروسيل للحملة' };
 const setting = { group: 'settings', name: 'Providers', words: 'models carousel' }, person = { group: 'people', name: 'Omar Carousel' };
 assert.equal(firstChoice([message, card, task, setting], 'carousel'), message);
 assert.equal(firstChoice([message, card], 'كاروسيل'), message);
 // A title that begins with it is the name typed, and so is a person's or an Agent's name by any of its words.
 assert.equal(firstChoice([message, card, task], 'pause the'), task);
 assert.equal(firstChoice([message, card], 'اول'), card);
 assert.equal(firstChoice([message, task, setting, person], 'carousel'), person);
 // With no message, the first row found.
 assert.equal(firstChoice([card, task, setting], 'carousel'), card);
});

test('a message\'s words begin near the one looked for when it stands far into them (#5174)', () => {
 const far = 'We should first agree on the budget, the dates and who is in the room, then film the video on Sunday.';
 assert.equal(fromMatch(far, 'video'), '…is in the room, then film the video on Sunday.');
 assert.equal(fromMatch('Film the video on Sunday.', 'video'), 'Film the video on Sunday.');
 assert.equal(fromMatch(far, 'poster'), far);
 // Arabic, after its article: the row begins with a whole word.
 assert.equal(fromMatch('اتفقنا على الميزانية والمواعيد ومن يحضر الاجتماع ثم نصور الفيديو يوم الأحد', 'فيديو'), '…ومن يحضر الاجتماع ثم نصور الفيديو يوم الأحد');
});
