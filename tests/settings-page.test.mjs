import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { settingsSections, settingsGroups, sectionGroup, visibleSections, pickSection, refusedSection, settingsHref, leavingSections, agentsMainFirst, usageTotals, usageModels, usageDays, usageApiCalls, usageSkills, usageTools, usageHours, usageBusiestHour, usageStreak, usageMoney, usageHeaviest, usageEmpty, usageRead, companyKnowledgeHref, learningSkillHref, activityLogHref, agentTab, agentTabs, agentTabFocus, memoryAgent, findSections, findGroups } from '../lib/settings-sections.mjs';
import { messages } from '../lib/i18n.mjs';

// #612 (spec #610): the sidebar is grouped by what a person changes. Company holds Company, Members, Company
// knowledge and Business lines (#1157); Agents holds Agents, Learning, Routines and Apps; Engine holds Providers and Usage; Backups, Your
// account and About stand on their own at the end.
test('the overlay lists its sections in groups, Backups, Your account, Your voice and About on their own at the end', () => {
  assert.deepEqual(settingsSections.map(([key]) => key), ['company', 'members', 'knowledge', 'lines', 'addons', 'agents', 'learning', 'routines', 'apps', 'models', 'voice', 'tools', 'usage', 'capabilities', 'hermes', 'backup', 'profile', 'account', 'your-voice', 'about']);
  assert.deepEqual(settingsGroups('owner', true).map(({ group, sections }) => [group, sections.map(([key]) => key)]), [
    ['company', ['company', 'members', 'knowledge', 'lines', 'addons']],
    ['agents', ['agents', 'learning', 'routines', 'apps']],
    ['engine', ['models', 'voice', 'tools', 'usage', 'capabilities', 'hermes']],
    [null, ['backup', 'profile', 'account', 'your-voice', 'about']],
  ]);
  for (const [key, label] of settingsSections) assert.ok(messages[label], `${key}: label`);
  for (const { group, label } of settingsGroups('owner')) assert.ok(group === null || messages[label], `${group}: label`);
  assert.equal(messages.settingsModels, 'Providers');
});

test('a Viewer sees only the Members, the Business lines, the Agents, their account and About; Usage is the Owner’s and the Managers’, in the same order', () => {
  assert.deepEqual(visibleSections('viewer').map(([key]) => key), ['members', 'lines', 'agents', 'profile', 'account', 'about']);
  // Your profile is everyone's, a Viewer's too (#3418): their own name and photo are theirs to change.
  assert.equal(pickSection('profile', 'viewer'), 'profile');
  // A Viewer still starts on the Agents (#1157), and reads the Members as the old Members page let them (#1351).
  assert.equal(pickSection(undefined, 'viewer'), 'agents');
  assert.equal(pickSection('lines', 'viewer'), 'lines');
  assert.equal(pickSection('members', 'viewer'), 'members');
  assert.deepEqual(visibleSections('contributor').map(([key]) => key), ['company', 'members', 'knowledge', 'lines', 'agents', 'learning', 'routines', 'apps', 'models', 'capabilities', 'profile', 'account', 'your-voice', 'about']);
  // Your voice is for everyone with a box (#1481): a Viewer has none.
  assert.ok(!visibleSections('viewer').some(([key]) => key === 'your-voice'));
  assert.notEqual(pickSection('your-voice', 'viewer'), 'your-voice');
  assert.deepEqual(visibleSections('manager').map(([key]) => key), settingsSections.map(([key]) => key).filter(key => key !== 'backup' && key !== 'hermes' && key !== 'tools' && key !== 'addons'));
  assert.deepEqual(visibleSections('owner', true).map(([key]) => key), settingsSections.map(([key]) => key));
  // A group none of whose pages the person may open is not drawn at all.
  assert.deepEqual(settingsGroups('viewer').map(({ group, sections }) => [group, sections.map(([key]) => key)]), [['company', ['members', 'lines']], ['agents', ['agents']], [null, ['profile', 'account', 'about']]]);
  assert.deepEqual(settingsGroups('contributor').find(({ group }) => group === 'engine').sections.map(([key]) => key), ['models', 'capabilities']);
});

// #3402: a section the reader may not open is named, so Settings says so above the one it opens instead of opening
// another silently; a section they have, no section asked, or an unknown key names none.
test('a section the reader may not open is named, and nothing else is (#3402)', () => {
  assert.equal(pickSection('apps', 'viewer'), 'agents');
  assert.equal(refusedSection('apps', 'viewer'), 'settingsApps');
  assert.equal(refusedSection('usage', 'contributor'), 'usage');
  assert.equal(refusedSection('backup', 'owner', false), 'settingsBackup');
  assert.equal(refusedSection('apps', 'contributor'), null);
  assert.equal(refusedSection('members', 'viewer'), null);
  assert.equal(refusedSection(undefined, 'viewer'), null);
  assert.equal(refusedSection('nothing-here', 'viewer'), null);
  // The Engine dashboard is a row that leaves Settings, never a section opened here.
  assert.equal(refusedSection('hermes', 'owner', true), null);
});

test('a learned Skill opens its page for the Roles that read Learning, and only for a name the page accepts (#2066)', () => {
 const skill = { agent: 'a-1', name: 'weekly-recap' };
 for (const role of ['owner', 'manager', 'contributor'])
  assert.equal(learningSkillHref('rs', role, skill), '/c/rs/settings?section=learning&agent=a-1&skill=weekly-recap', role);
 assert.equal(learningSkillHref('rs', 'viewer', skill), undefined);
 // A name the page would not accept, and no Skill at all, link nowhere.
 assert.equal(learningSkillHref('rs', 'owner', { ...skill, name: 'Weekly Recap' }), undefined);
 assert.equal(learningSkillHref('rs', 'owner', undefined), undefined);
});

test('the breadcrumb names the group of the open page, and nothing for a page on its own', () => {
  assert.equal(sectionGroup('members')?.label, 'settingsCompany');
  assert.equal(sectionGroup('routines')?.label, 'agents');
  assert.equal(sectionGroup('usage')?.label, 'settingsGroupEngine');
  for (const key of ['backup', 'profile', 'account', 'about']) assert.equal(sectionGroup(key), null, key);
});

test('the install owner alone sees Backup (#33, #917)', () => {
  assert.equal(visibleSections('owner', true).length, 20);
  assert.equal(visibleSections('owner').length, 18);
  // The install owner sees it whatever their Role in this Company, as the database checks it (#917).
  for (const role of ['owner', 'manager', 'contributor', 'viewer']) {
    assert.ok(visibleSections(role, true).some(([key]) => key === 'backup'), `Backup is the install owner's: ${role}`);
    assert.equal(pickSection('backup', role, true), 'backup', `a request for Backup opens it: ${role}`);
    assert.ok(!visibleSections(role).some(([key]) => key === 'backup'), `no one else sees Backup: ${role}`);
    assert.notEqual(pickSection('backup', role), 'backup', `a request for Backup falls back: ${role}`);
  }
  // The Add-ons are every Administrator's alone (#1367).
  for (const role of ['manager', 'contributor', 'viewer']) assert.notEqual(pickSection('addons', role), 'addons', `a request for Add-ons falls back: ${role}`);
  // An Administrator who is not the install owner has gtmworks's own Settings and no Backup.
  assert.notEqual(pickSection('backup', 'owner'), 'backup');
});

// #1132: the tools' keys are an Administrator's alone, in the Engine group; a request for them from any other Role falls
// back to another section.
test('an Administrator alone sees the tools\' keys', () => {
  for (const role of ['manager', 'contributor', 'viewer']) {
    assert.ok(!visibleSections(role).some(([key]) => key === 'tools'), role);
    assert.notEqual(pickSection('tools', role), 'tools', role);
  }
  assert.equal(pickSection('tools', 'owner'), 'tools');
  assert.equal(sectionGroup('tools')?.label, 'settingsGroupEngine');
});

// #869, #3707: the Engine logs and system page is a section of Settings in the Engine group, the install owner's
// Administrator alone (#915), and its own page links to the Company's raw Engine dashboard. Every other Role sees no
// section and no search hit.
test('Engine logs and system is the install owner Administrator\'s Settings section, with the dashboard linked inside it', () => {
  for (const role of ['manager', 'contributor', 'viewer']) assert.ok(!visibleSections(role, true).some(([key]) => key === 'hermes'), role);
  assert.ok(visibleSections('owner', true).some(([key]) => key === 'hermes'));
  assert.equal(settingsHref('rs-learning', 'hermes'), '/c/rs-learning/settings?section=hermes');
  assert.equal(pickSection('hermes', 'owner', true), 'hermes');
  for (const role of ['owner', 'manager', 'viewer']) assert.notEqual(pickSection('hermes', role), 'hermes', role);
  assert.deepEqual(findSections('advanced', 'owner', key => messages[key], true).map(([key]) => key), ['hermes']);
  assert.deepEqual(findSections('advanced', 'manager', key => messages[key], true), []);
  // The raw dashboard path is no longer a Settings address.
  assert.ok(leavingSections.size === 0);
});

test('a request opens the section asked for only when the person may see it, else their first one', () => {
  assert.equal(pickSection(undefined, 'owner'), 'company');
  assert.equal(pickSection('usage', 'manager'), 'usage');
  // Voice (#863) is the Owner's and the Managers', as Usage is.
  assert.equal(pickSection('voice', 'manager'), 'voice');
  assert.equal(pickSection('voice', 'contributor'), 'company');
  assert.equal(pickSection('voice', 'viewer'), 'agents');
  assert.equal(pickSection('nonsense', 'owner'), 'company');
  assert.equal(pickSection('usage', 'contributor'), 'company');
  assert.equal(pickSection(undefined, 'viewer'), 'agents');
  assert.equal(pickSection('company', 'viewer'), 'agents');
  assert.equal(pickSection('usage', 'viewer'), 'agents');
  assert.equal(pickSection('account', 'viewer'), 'account');
  assert.equal(pickSection('members', 'viewer'), 'members');
  assert.equal(pickSection('members', 'contributor'), 'members');
  assert.equal(pickSection('about', 'viewer'), 'about');
  // About is everyone's (#616): the installed version and its notes are no Role's secret.
  for (const role of ['owner', 'manager', 'contributor', 'viewer']) assert.equal(pickSection('about', role), 'about', role);
});

// #192: "Open company knowledge" in an Agent's memory is the Company knowledge section, which a Viewer may not open.
test('Company knowledge has an address for everyone but a Viewer', () => {
  for (const role of ['owner', 'manager', 'contributor']) assert.equal(companyKnowledgeHref('rs', role), '/c/rs/settings?section=knowledge', role);
  assert.equal(companyKnowledgeHref('rs', 'viewer'), undefined);
});

test('every overlay state has one address', () => {
  // The bare address is Settings' own page: on a phone its list, on a computer the first section too (#3950).
  assert.equal(settingsHref('rs', 'company'), '/c/rs/settings?section=company');
  assert.equal(settingsHref('rs', 'agents'), '/c/rs/settings?section=agents');
  assert.equal(settingsHref('rs', 'agents', { agent: 'a-1' }), '/c/rs/settings?agent=a-1');
  assert.equal(settingsHref('rs', 'usage', { period: '30' }), '/c/rs/settings?section=usage&period=30');
  assert.equal(settingsHref('rs', 'account'), '/c/rs/settings?section=account');
  assert.equal(settingsHref('rs', 'members'), '/c/rs/settings?section=members');
});

test('the Agents list puts the main Agent first and keeps the others in order', () => {
  const agents = [{ id: 'a', is_default: false }, { id: 'b', is_default: true }, { id: 'c', is_default: false }];
  assert.deepEqual(agentsMainFirst(agents).map(agent => agent.id), ['b', 'a', 'c']);
});

// #193: the Memory tab of an Agent's page is a real tab with its own address, and the address opens it with the focus.
test('an Agent’s Memory tab has its own address and opens with the focus on it', () => {
  assert.equal(settingsHref('rs', 'agents', { agent: 'a-1', tab: 'memory' }), '/c/rs/settings?agent=a-1&tab=memory');
  assert.equal(settingsHref('rs', 'agents', { agent: 'a-1' }), '/c/rs/settings?agent=a-1');
  assert.equal(agentTab('memory'), 'memory');
  for (const other of [undefined, '', 'settings', 'anything']) assert.equal(agentTab(other), 'settings', String(other));
  assert.equal(agentTabFocus('memory'), 'sov-tab-memory');
  assert.equal(agentTabFocus('settings'), 'sov-tab-settings');
  // #1211: Advanced settings is an Administrator's alone; anyone else's address opens Settings and offers no such tab.
  assert.equal(agentTab('advanced', true), 'advanced');
  for (const owner of [false, undefined]) assert.equal(agentTab('advanced', owner), 'settings');
  assert.deepEqual(agentTabs(true), ['settings', 'memory', 'advanced']);
  assert.deepEqual(agentTabs(false), ['settings', 'memory']);
  assert.equal(agentTabFocus('advanced'), 'sov-tab-advanced');
});

// #193, #2067: Company knowledge links to the memory of the main Agent the reader sees, or to the first Agent they see
// when the main one is not in their list; a reader who sees no Agent is offered no link.
test('Company knowledge opens the memory of the main Agent, else the first one', () => {
  const main = { id: 'main', is_default: true }, ads = { id: 'ads', is_default: false }, seo = { id: 'seo', is_default: false };
  assert.equal(memoryAgent([main, ads, seo]).id, 'main');
  assert.equal(memoryAgent([seo, main]).id, 'main');
  assert.equal(memoryAgent([ads, seo]).id, 'ads');
  assert.equal(memoryAgent([main]).id, 'main');
  assert.equal(memoryAgent([]), null);
});

// #347: the period is Hermes's (its usage analytics over the days asked); the totals add up this company's profiles.
// #3369: the Engine's estimated and actual cost are summed with them, and one profile's unknown cost reads unknown
// rather than a zero it does not know.
test('usage totals add up only this company’s profiles, and count the ones Hermes could not be asked about apart', () => {
  const rows = [
    { company_id: 'rs', input: 100, output: 20, sessions: 2, cost: 0.12, actual: 0.1 },
    { company_id: 'rs', input: 10, output: 5, sessions: 1, cost: 0.03, actual: 0 },
    { company_id: 'rs', input: null, output: null, sessions: null, cost: null, actual: null },
    { company_id: 'other', input: 5000, output: 0, sessions: 9, cost: 9, actual: 9 },
  ];
  assert.deepEqual(usageTotals(rows, 'rs'), { tokens: 135, sessions: 3, cost: null, actual: null, unknown: 1 }, 'one unread profile leaves the money unknown, never a subtotal');
  assert.deepEqual(usageTotals([], 'rs'), { tokens: 0, sessions: 0, cost: 0, actual: 0, unknown: 0 });
  const unknownCost = [{ company_id: 'rs', input: 10, output: 5, sessions: 1, cost: null, actual: null }];
  assert.deepEqual(usageTotals(unknownCost, 'rs'), { tokens: 15, sessions: 1, cost: null, actual: null, unknown: 0 }, 'a cost the Engine did not answer is unknown, never zero');
  // A profile the Engine did not answer has null costs as well as null tokens: the cost is unknown, never a subtotal (#3369).
  assert.deepEqual(usageTotals([...rows, { company_id: 'rs', input: null, output: null, sessions: null, cost: null, actual: null }], 'rs'),
   { tokens: 135, sessions: 3, cost: null, actual: null, unknown: 2 }, 'the tokens count what was read, and the money stays unknown');
});

// #32: Hermes's by_model rows are each model's own count, added across the profiles that ran on it, and always their
// own table: Hermes merges auxiliary usage into them, so their sum can pass the totals and is never added to them.
// #3369: each model's estimate is added with its count, and the table's sum can pass the total's for the same reason.
test('the per-model table adds each model across the company’s profiles, apart from the totals', () => {
  const rows = [
    { company_id: 'rs', input: 100, output: 20, sessions: 2, models: [{ model: 'opus', input: 160, output: 10, sessions: 1, cost: 0.2 }, { model: 'gpt', input: 40, output: 10, sessions: 1, cost: 0.08 }] },
    { company_id: 'rs', input: 10, output: 5, sessions: 1, models: [{ model: 'opus', input: 10, output: 5, sessions: 1, cost: 0.03 }] },
    { company_id: 'other', input: 5000, output: 0, sessions: 9, models: [{ model: 'gemini', input: 9000, output: 0, sessions: 9, cost: 4 }] },
  ];
  const models = usageModels(rows, 'rs');
  assert.deepEqual(models, [
    { model: 'opus', input: 170, output: 15, sessions: 2, cost: 0.23 },
    { model: 'gpt', input: 40, output: 10, sessions: 1, cost: 0.08 },
  ]);
  assert.equal(models.reduce((sum, model) => sum + model.input + model.output, 0), 235);
  assert.equal(usageTotals(rows, 'rs').tokens, 135, 'the totals stay Hermes\'s own');
  assert.deepEqual(usageModels([], 'rs'), []);
  // A model whose cost one profile did not answer reads unknown, never a partial sum.
  const unknown = [{ company_id: 'rs', input: 1, output: 1, sessions: 1, models: [{ model: 'opus', input: 1, output: 1, sessions: 1, cost: 0.2 }, { model: 'opus', input: 1, output: 1, sessions: 1, cost: null }] }];
  assert.deepEqual(usageModels(unknown, 'rs'), [{ model: 'opus', input: 2, output: 2, sessions: 2, cost: null }]);
  // A profile the Engine did not answer has no model rows: the table would be a subtotal, so it is unknown (#3369).
  assert.equal(usageModels([...unknown, { company_id: 'rs', input: null, output: null, sessions: null, models: null }], 'rs'), null);
});

// #3369: the Engine's per-day rows are each day's own, added across the company's profiles and read newest first.
test('the per-day table adds each calendar day across the company’s profiles, newest first, and a day\'s cost it did not answer is unknown', () => {
  const rows = [
    { company_id: 'rs', input: 10, output: 1, sessions: 1, daily: [{ day: '2026-12-13', sessions: 1, cost: 0.2, input: 10, output: 1, apiCalls: 3 }, { day: '2026-12-12', sessions: 2, cost: 0.4, input: 20, output: 2, apiCalls: 4 }] },
    { company_id: 'rs', input: 5, output: 1, sessions: 1, daily: [{ day: '2026-12-13', sessions: 2, cost: 0.3, input: 5, output: 1, apiCalls: 1 }] },
    { company_id: 'rs', input: 1, output: 1, sessions: 1, daily: [{ day: '2026-12-11', sessions: 1, cost: null, input: 1, output: 1, apiCalls: 0 }] },
    { company_id: 'other', input: 9, output: 9, sessions: 9, daily: [{ day: '2026-12-13', sessions: 9, cost: 9, input: 9, output: 9, apiCalls: 9 }] },
  ];
  assert.deepEqual(usageDays(rows, 'rs'), [
    { day: '2026-12-13', sessions: 3, cost: 0.5, input: 15, output: 2, apiCalls: 4 },
    { day: '2026-12-12', sessions: 2, cost: 0.4, input: 20, output: 2, apiCalls: 4 },
    { day: '2026-12-11', sessions: 1, cost: null, input: 1, output: 1, apiCalls: 0 },
  ]);
  assert.deepEqual(usageDays([], 'rs'), []);
  // A profile whose days the Engine did not answer makes the table unknown, never a subtotal of the rest (#3369); a read
  // that answered an empty list is an empty table.
  assert.equal(usageDays([{ company_id: 'rs', input: 0, output: 0, sessions: 0, daily: null }], 'rs'), null);
  assert.equal(usageDays([{ company_id: 'rs', input: 0, output: 0, sessions: 0, daily: [{ day: '2026-12-13', sessions: 1, cost: 0.2 }] }], 'rs'), null, 'a day missing its tokens or API calls is unknown, never zero');
  assert.deepEqual(usageDays([{ company_id: 'rs', input: 0, output: 0, sessions: 0, daily: [] }], 'rs'), []);
});

// #3996: the API calls total adds across the profiles that answered, and is unknown when one did not; the top Skills
// and tools add each one across the profiles, never showing a subtotal when one profile did not answer.
test('API calls, top Skills and tools add across the company’s profiles, and stay unknown when one profile did not answer', () => {
  const rows = [
    { company_id: 'rs', input: 10, output: 1, sessions: 1, apiCalls: 3, skills: [{ skill: 'Brand', views: 2, edits: 0, total: 2, lastUsed: '2026-12-13T10:00:00.000Z' }], tools: [{ tool: 'web_search', count: 2 }] },
    { company_id: 'rs', input: 5, output: 1, sessions: 1, apiCalls: 4, skills: [{ skill: 'Brand', views: 1, edits: 1, total: 2, lastUsed: '2026-12-14T10:00:00.000Z' }, { skill: 'Ads', views: 1, edits: 0, total: 1, lastUsed: null }], tools: [{ tool: 'web_search', count: 1 }, { tool: 'read_file', count: 1 }] },
    { company_id: 'other', input: 9, output: 9, sessions: 9, apiCalls: 99, skills: [{ skill: 'Other', views: 5, edits: 0, total: 5, lastUsed: null }], tools: [{ tool: 'other', count: 9 }] },
  ];
  assert.equal(usageApiCalls(rows, 'rs'), 7);
  assert.equal(usageApiCalls([{ company_id: 'rs', input: null, output: null, sessions: null, apiCalls: null }], 'rs'), null);
  assert.equal(usageApiCalls([], 'rs'), 0);
  assert.deepEqual(usageSkills(rows, 'rs'), [
    { skill: 'Brand', views: 3, edits: 1, total: 4, lastUsed: '2026-12-14T10:00:00.000Z' },
    { skill: 'Ads', views: 1, edits: 0, total: 1, lastUsed: null },
  ]);
  assert.equal(usageSkills([{ company_id: 'rs', input: 0, output: 0, sessions: 0, skills: null }], 'rs'), null);
  assert.deepEqual(usageTools(rows, 'rs'), [
    { tool: 'web_search', count: 3, percentage: 75 },
    { tool: 'read_file', count: 1, percentage: 25 },
  ]);
  assert.equal(usageTools([{ company_id: 'rs', input: 0, output: 0, sessions: 0, tools: null }], 'rs'), null);
});

// #4041: the Busiest hours histogram adds each company's profiles' hour counts and names its busiest hour, and the
// no-failed-run streak takes the shortest of the profiles that had a failed run; missing data stays unknown.
test('the Busiest hours histogram and the no-failed-run streak add across the company\'s profiles and stay unknown when one did not answer', () => {
  const zero = Array(24).fill(0);
  const a = [...zero]; a[9] = 2; a[14] = 1;
  const b = [...zero]; b[14] = 3; b[23] = 1;
  const rows = [
    { company_id: 'rs', hours: a, streak: 4, failedRun: true },
    { company_id: 'rs', hours: b, streak: 7, failedRun: true },
    { company_id: 'other', hours: [24, ...Array(23).fill(0)], streak: 1, failedRun: true },
  ];
  const hours = usageHours(rows, 'rs');
  assert.equal(hours[9], 2); assert.equal(hours[14], 4); assert.equal(hours[23], 1);
  assert.equal(usageBusiestHour(hours), 14);
  assert.equal(usageBusiestHour([...zero]), null);
  assert.equal(usageHours([...rows, { company_id: 'rs', hours: null }], 'rs'), null, 'one profile without hours leaves the histogram unknown');
  assert.deepEqual(usageHours([], 'rs'), zero);
  assert.deepEqual(usageStreak(rows, 'rs'), { days: 4, failedRun: true }, 'the most recent failure governs the company');
  assert.deepEqual(usageStreak([{ company_id: 'rs', failedRun: false }], 'rs'), { days: null, failedRun: false });
  assert.deepEqual(usageStreak([{ company_id: 'rs', failedRun: true, streak: 2 }, { company_id: 'rs', failedRun: false }], 'rs'), { days: 2, failedRun: true });
  assert.equal(usageStreak([...rows, { company_id: 'rs', failedRun: null, streak: null }], 'rs'), null, 'one profile without an outcome read leaves the streak unknown');
  assert.equal(usageStreak([{ company_id: 'rs', failedRun: true, streak: null }], 'rs'), null);
});

// #3369: the Engine counts dollars, so the cost is written in the reader's language but never as another currency.
test('a cost is written in dollars in the reader\'s language', () => {
  assert.equal(usageMoney(1234.5, 'en-US-u-nu-latn'), '$1,234.50');
  assert.equal(usageMoney(0, 'en-US-u-nu-latn'), '$0.00');
  assert.match(usageMoney(1234.5, 'ar-EG-u-nu-latn'), /1,234\.50/);
  assert.doesNotMatch(usageMoney(1234.5, 'ar-EG-u-nu-latn'), /ج\.م|EGP|£/);
});

test('the heaviest Agent is the one whose profile used the most tokens, and the period is empty only with nothing to show', () => {
  const rows = [
    { company_id: 'rs', input: 100, output: 20, sessions: 2, models: [] },
    { company_id: 'rs', input: 10, output: 5, sessions: 1, models: [] },
    { company_id: 'other', input: 5000, output: 0, sessions: 9, models: [] },
  ];
  assert.deepEqual(usageHeaviest(rows, 'rs'), rows[0]);
  assert.equal(usageHeaviest([], 'rs'), null);
  assert.equal(usageEmpty([]), true);
  assert.equal(usageEmpty([{ company_id: 'rs', input: 0, output: 0, sessions: 0, models: [] }]), true);
  assert.equal(usageEmpty([{ company_id: 'rs', input: 0, output: 0, sessions: 0, models: [{ model: 'opus', input: 1, output: 0, sessions: 1 }] }]), false);
  assert.equal(usageEmpty([{ company_id: 'rs', input: null, output: null, sessions: null, models: null }]), false, 'unknown usage is shown, never an empty period');
  assert.equal(usageEmpty(rows), false);
});

// #900 (ADR 0030): a usage read is one to keep only when the Engine counted every profile; a profile it did not answer
// for (unknown usage) makes the read a failed one, so the last good read stays while it is read again.
test('a usage read is good only when every profile\'s usage is known', () => {
  assert.equal(usageRead([]), true, 'no managed profile is a good, empty read');
  assert.equal(usageRead([{ company_id: 'rs', input: 5, output: 1, sessions: 1, models: [] }]), true);
  assert.equal(usageRead([{ company_id: 'rs', input: 5, output: 1, sessions: 1, models: [] }, { company_id: 'rs', input: null, output: null, sessions: null, models: null }]), false);
  assert.equal(usageRead(null), false);
  assert.equal(usageRead({ error: 'settingFailed' }), false);
});

test('the overlay shows no invented figures: no prices, no sample usage or backups', () => {
  const source = readFileSync('app/settings-page.tsx', 'utf8');
  assert.doesNotMatch(source, /EGP|جنيه|MB|Opus|GPT|Gemini/);
  // The Models section keeps one slot for the Company's Providers, its subscription sign-ins and keys (#3, #617), drawn
  // by its parts as each read lands (#791).
  assert.match(source, /<ModelsParts /);
  assert.match(readFileSync('app/settings-models-parts.tsx', 'utf8'), /<CompanyProviders /);
});

// #2564: the Models parts are one lazy unit with no Suspense boundary of its own. A boundary made the server send the part in a
// hidden segment after the shell, and a client that drew the part before the segment arrived held every id of the section
// twice for a moment; without one the part is in the page's own HTML (tests/settings-models-once.spec.ts watches it).
test('Settings → Models is one lazy unit with no boundary of its own, and its parts are drawn directly', () => {
  assert.match(readFileSync('app/settings-page.tsx', 'utf8'), /import \{[^}]*\bModelsParts\b[^}]*\} from '\.\/settings-lazy'/);
  const lazySource = readFileSync('app/settings-lazy.tsx', 'utf8');
  assert.match(lazySource, /lazy\(\(\)=>import\('\.\/settings-models-parts'\)/);
  assert.match(lazySource, /export function ModelsParts\([^)]*\) \{ return <LazyModelsParts \{\.\.\.props\}\/>; \}/);
  const parts = readFileSync('app/settings-models-parts.tsx', 'utf8');
  assert.doesNotMatch(parts, /from '\.\/settings-lazy'/);
  assert.match(parts, /from '\.\/settings-models'/);
});

// Finding a setting by name (#613): only the sections the Role sees, by the name the interface gives them.
test('a search finds the sections the Role sees by their name, and nothing else', () => {
  const en = key => messages[key];
  assert.deepEqual(findSections('', 'owner', en).map(([key]) => key), visibleSections('owner').map(([key]) => key));
  assert.deepEqual(findSections('  ', 'viewer', en).map(([key]) => key), ['members', 'lines', 'agents', 'profile', 'account', 'about']);
  // A person's own name and photo are found on Your profile (#3418).
  assert.deepEqual(findSections('photo', 'viewer', en).map(([key]) => key), ['profile']);
  assert.deepEqual(findSections('back', 'owner', en, true).map(([key]) => key), ['backup']);
  assert.deepEqual(findSections('  ACCOUNT ', 'owner', en).map(([key]) => key), ['account']);
  // The section's own name finds it.
  assert.deepEqual(findSections('routines', 'owner', en).map(([key]) => key), ['routines']);
  // Backup is the install owner's (#917), whatever their Role, Usage the Owner's and Managers': a Role that may not open
  // them is never told they exist.
  assert.deepEqual(findSections('back', 'manager', en), []);
  assert.deepEqual(findSections('back', 'owner', en), []);
  assert.deepEqual(findSections('back', 'viewer', en, true).map(([key]) => key), ['backup']);
  assert.deepEqual(findSections('usage', 'contributor', en), []);
  assert.deepEqual(findSections('company', 'viewer', en).map(([key]) => key), ['members', 'lines'], 'a Viewer\'s Company pages are the Members (#1351) and the Business lines');
  assert.deepEqual(findSections('lines', 'viewer', en).map(([key]) => key), ['lines']);
  assert.deepEqual(findSections('members', 'viewer', en).map(([key]) => key), ['members']);
  assert.deepEqual(findSections('zzz', 'owner', en), []);
});

// #1552: "Find a setting" finds a page by what a person wants to do, in plain words, kept
// beside the name in the catalogues (settingsFind.<key>).
test('a search finds Members by what a Member would type', () => {
  const en = key => messages[key];
  for (const word of ['hide', 'show', 'who can see', 'visible', 'access', 'permission', 'private', 'invite', 'role'])
    assert.ok(findSections(word, 'owner', en).some(([key]) => key === 'members'), word);
  // A page the Role may not open is not found by its words either: Backup's "restore" for a Manager.
  assert.deepEqual(findSections('restore', 'manager', en), []);
  // Each typed word may sit in a different field: “invite members” is a word of what Members does and its own name,
  // as the one search box finds it.
  assert.deepEqual(findSections('invite members', 'owner', en).map(([key]) => key), ['members']);
});

test('a search for what the work cost finds Usage (#3369)', () => {
  const en = key => messages[key];
  for (const word of ['cost', 'spend', 'price', 'bill', 'money'])
    assert.ok(findSections(word, 'owner', en).some(([key]) => key === 'usage'), word);
  // A Role that cannot open Usage does not find it by its words either.
  assert.deepEqual(findSections('cost', 'contributor', en), []);
});

test('every Settings section has its search words in the catalogue (#1552)', () => {
  for (const [key] of settingsSections)
    assert.ok(messages[`settingsFind.${key}`]?.trim(), `${key}: search words`);
});

test('a search keeps the sidebar\'s groups (#612): a group named by the search keeps the pages the Role may open in it', () => {
  const en = key => messages[key];
  const shape = groups => groups.map(({ group, sections }) => [group, sections.map(([key]) => key)]);
  assert.deepEqual(shape(findGroups('', 'owner', en)), shape(settingsGroups('owner')));
  assert.deepEqual(shape(findGroups('engine', 'owner', en, true)), [['engine', ['models', 'voice', 'tools', 'usage', 'capabilities', 'hermes']]]);
  assert.deepEqual(shape(findGroups('engine', 'owner', en)), [['engine', ['models', 'voice', 'tools', 'usage', 'capabilities']]]);
  assert.deepEqual(shape(findGroups('engine', 'contributor', en)), [['engine', ['models', 'capabilities']]]);
  assert.deepEqual(shape(findGroups('engine', 'viewer', en)), []);
  assert.deepEqual(shape(findGroups('knowledge', 'owner', en)), [['company', ['knowledge']]]);
  assert.deepEqual(shape(findGroups('keys', 'owner', en)), [['engine', ['tools']]]);
  assert.deepEqual(shape(findGroups('keys', 'manager', en)), []);
  assert.deepEqual(shape(findGroups('a', 'viewer', en)), shape(settingsGroups('viewer')).filter(([, keys]) => keys.length));
});

// #915 (decision 0081): the row that opens the Engine's own dashboard is the install owner's alone, and only where they
// are an Administrator. Every other Administrator sees gtmworks's own settings and no such row, in the list or a search.
test('the Engine dashboard row is shown only to an Administrator who is the install owner', () => {
  const t = key => messages[key] ?? key;
  assert.ok(visibleSections('owner', true).some(([key]) => key === 'hermes'));
  for (const [role, installOwner] of [['owner', false], ['owner', undefined], ['manager', true], ['contributor', true], ['viewer', true]]) {
    assert.ok(!visibleSections(role, installOwner).some(([key]) => key === 'hermes'), `${role} ${installOwner}`);
    assert.ok(!findSections('logs', role, t, installOwner).some(([key]) => key === 'hermes'), `${role} ${installOwner} search`);
  }
  assert.deepEqual(findSections('logs', 'owner', t, true).map(([key]) => key), ['hermes']);
  // Backup is the install owner's alone too (#33, #917).
  assert.ok(!visibleSections('owner', false).some(([key]) => key === 'backup'));
  assert.ok(visibleSections('owner', true).some(([key]) => key === 'backup'));
  // It reads as a technical tool, and never names the Engine's product (#286).
  assert.equal(messages.settingsEngineDashboard, 'Engine logs and system (advanced)');
});

// #3370: an Activity log line opens its App, its Routine's row, an Agent's page (Advanced for an Engine setting, an
// Administrator's alone) or a Member's row, and nothing for a Role whose Settings has no such page.
test('an Activity log line opens its App, Routine, Agent setting or Member for a Role that may open it (#3370)', () => {
 assert.equal(activityLogHref('rs', 'owner', { kind: 'app', key: 'airtable' }), '/c/rs/settings?section=apps&app=airtable');
 assert.equal(activityLogHref('rs', 'viewer', { kind: 'app', key: 'airtable' }), undefined);
 assert.equal(activityLogHref('rs', 'manager', { kind: 'routine', agent: 'a-1', id: 'aa00000000b1' }), '/c/rs/settings?section=routines&agent=a-1&routine=aa00000000b1');
 assert.equal(activityLogHref('rs', 'viewer', { kind: 'routine', agent: 'a-1', id: 'aa00000000b1' }), undefined);
 assert.equal(activityLogHref('rs', 'owner', { kind: 'agent', id: 'a-1', tab: 'advanced' }), '/c/rs/settings?agent=a-1&tab=advanced');
 assert.equal(activityLogHref('rs', 'manager', { kind: 'agent', id: 'a-1', tab: 'advanced' }), '/c/rs/settings?agent=a-1');
 assert.equal(activityLogHref('rs', 'owner', { kind: 'member', id: 'p-1' }), '/c/rs/settings?section=members#member-p-1');
 assert.equal(activityLogHref('rs', 'viewer', { kind: 'member', id: 'p-1' }), '/c/rs/settings?section=members#member-p-1');
 assert.equal(activityLogHref('rs', 'owner', null), undefined);
});

// #3959: #3951's density rule `.sov-page :is(.set-input, …) { min-height: 32px }` out-ranked `.set-textarea`'s 88 px and
// `.set-textarea--tall`'s 136 px (app/shell/details.css, #1454), so the About box drew 80 px; the invitation's phone rule `.inv .set-input { height: 44px }` squashed its note's three
// rows the same way. A Settings rule that sets the
// height of `.set-input` names the element it means (input, select) or is a textarea's own rule; a bare `.set-input` would
// reach the textareas too.
test('no height rule of Settings reaches a textarea through a bare .set-input (#3959)', () => {
  const css = readFileSync(new URL('../app/settings.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const bare = [];
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(^|[;\s])(min-)?height\s*:/.test(body)) continue;
    for (const { index } of selector.matchAll(/\.set-input(?![\w-])/g)) {
      const before = selector.slice(0, index), after = selector.slice(index + '.set-input'.length);
      if (!/(^|[\s>+~(,])(input|select)\)?$/.test(before) && !after.startsWith('.set-textarea')) bare.push(selector.trim());
    }
  }
  assert.deepEqual(bare, []);
});

// #3960's review: the invitation's note was a `<textarea className="set-input">`, which takes the one-line input's
// `height: 34px` (app/shell/details.css); only `.set-textarea` gives a multi-line box its height back (#1454). #3963's
// review: the Company description took `set-input` through a spread of props, so the whole tag is read, in any order,
// and a tag whose only class comes from spread props is refused.
test('every textarea drawn as a .set-input also carries .set-textarea (#3959)', () => {
  const lacking = [];
  const walk = (/** @type {URL} */ dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) walk(url);
      else if (entry.name.endsWith('.tsx'))
        for (const [tag] of readFileSync(url, 'utf8').matchAll(/<textarea\b[\s\S]*?\/>/g)) {
          const names = [...tag.matchAll(/className="([^"]*)"/g)].flatMap(([, value]) => value.split(/\s+/));
          if ((names.includes('set-input') || (names.length === 0 && tag.includes('{...'))) && !names.includes('set-textarea')) lacking.push(`${url.pathname.split('/app/').pop()}: ${tag.replace(/\s+/g, ' ').slice(0, 80)}`);
        }
    }
  };
  walk(new URL('../app/', import.meta.url));
  assert.deepEqual(lacking, []);
});
