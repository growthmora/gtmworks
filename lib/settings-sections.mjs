import { searchFold } from './arabic-search.mjs';
import { roleAtLeast } from './member-roles.mjs';

// Settings (design-reference/app.js, SOV_SECS), a page of the frame since #3812: its sections in order, who sees which,
// and the address of each state. /c/<slug>/settings opens it on its first section and
// ?section=<key>[&agent=<id>] opens a section or one Agent's page, so every state has an address a test or a link can open.

// [key, message key, icon, belongs to the company (hidden from a Viewer), its sidebar group (#612), who alone sees it:
// 'owner' for every Administrator, 'installOwnerAdmin' for an Administrator who is also the install owner (#915),
// 'installOwner' for the install owner alone, whatever their Role here (#917)]
// The order is the sidebar's, group by group: Company, Agents and Engine, then the pages that stand on their own.
export const settingsSections = [
  ['company', 'settingsCompany', 'building', true, 'company'],
  // The Members (#612): every Role reads who is in the team; a Contributor and up also reads the change log (#1351,
  // #3995), and only an Administrator or a Manager changes a Member.
  ['members', 'members', 'team', false, 'company'],
  ['knowledge', 'settingsKnowledge', 'book', true, 'company'],
  // The Company's Business lines (#1157, spec #1050): every Role reads them, a Viewer too, as everyone who sees the board
  // sees the lines; only an Administrator makes one.
  ['lines', 'settingsLines', 'layers', false, 'company'],
  // The Add-ons of gtmworks's official catalogue (#1367, ADR 0045): an Administrator's alone to install, remove and update.
  ['addons', 'settingsAddons', 'box', true, 'company', 'owner'],
  ['agents', 'agents', 'bot', false, 'agents'],
  ['learning', 'settingsLearning', 'bulb', true, 'agents'],
  ['routines', 'settingsRoutines', 'repeat', true, 'agents'],
  ['apps', 'settingsApps', 'plug', true, 'agents'],
  ['models', 'settingsModels', 'cpu', true, 'engine'],
  // The Company's speech-to-text options (#863): the Owner's to set, the Managers' to read.
  ['voice', 'settingsVoicePage', 'mic', true, 'engine'],
  // The keys the Company's tools use (#1132): an Administrator's alone, as the keys are.
  ['tools', 'settingsToolKeys', 'key', true, 'engine', 'owner'],
  ['usage', 'usage', 'gauge', true, 'engine'],
  // Every capability of the pinned Engine and where it lives in gtmworks (#3707): for every Role that works in Settings,
  // as it only says where things are.
  ['capabilities', 'settingsCapabilities', 'spark', true, 'engine'],
  // The Company's own Engine dashboard (#869): not a section of Settings but a row that leaves them for the dashboard,
  // in the same tab. It is the install owner's alone, for technical pages such as logs (#915, decision 0081): every
  // setting is drawn in gtmworks, so another Administrator never needs it. It reads as a technical tool and never names
  // the Engine's product (#286).
  ['hermes', 'settingsEngineDashboard', 'monitor', true, 'engine', 'installOwnerAdmin'],
  // Backup is the install owner's alone (#917, decision 0156), whatever their Role in this Company: they are the one who
  // takes the install's backups.
  ['backup', 'settingsBackup', 'archive', true, null, 'installOwner'],
  // A person's own name, photo, username and bio (#3418, GLOSSARY: Your profile): everyone's, a Viewer's too, as the
  // sidebar's person row opens it.
  ['profile', 'settingsProfile', 'user', false, null],
  ['account', 'settingsAccount', 'shield', false, null],
  // A Member's own voice preferences (#1481), beside their account: every Role with a box has it, so not a Viewer, who
  // writes nothing; the flag that keeps the Company's pages from a Viewer keeps this one too.
  ['your-voice', 'settingsYourVoice', 'live', true, null],
  // The installed version, its What's new and its licenses (#616): everyone's, as the version is no Role's secret.
  ['about', 'settingsAboutApp', 'info', false, null],
];

// Each group's label; a page with no group stands on its own and has none.
const groupLabels = { company: 'settingsCompany', agents: 'agents', engine: 'settingsGroupEngine' };

// A Viewer sees only the Agents they work with, their account and About (reference: sovSecs); Usage (#32) and Voice
// (#863) are for the Owner and the Managers, as the reference's canManage() draws it; Backup is the install owner's alone,
// whatever their Role here (#33, #917).
const managedSections = ['usage', 'voice'];
// `installOwner` says whether this person is the install owner (public.is_install_owner), whatever their Role here.
export const visibleSections = (role, installOwner = false) => settingsSections.filter(([key, , , company, , only]) =>
  only === 'installOwner' ? installOwner === true
  : managedSections.includes(key) ? roleAtLeast(role, 'manager')
  : (!company || roleAtLeast(role, 'contributor')) && (!only || roleAtLeast(role, 'owner')) && (only !== 'installOwnerAdmin' || installOwner === true));

// The sidebar's groups for one person, in order, each with the pages they may open; a group with none is left out.
export function settingsGroups(role, installOwner = false) {
  const groups = [];
  for (const section of visibleSections(role, installOwner)) {
    const group = section[4];
    const last = groups.at(-1);
    if (last && last.group === group) last.sections.push(section);
    else groups.push({ group, label: group ? groupLabels[group] : null, sections: [section] });
  }
  return groups;
}

// The group a page sits in, for the breadcrumb (Settings › group › page); null for a page on its own.
export function sectionGroup(key) {
  const group = settingsSections.find(([name]) => name === key)?.[4];
  return group ? { group, label: groupLabels[group] } : null;
}

// Finding a setting by name or by what it does (#613, #1552): the sidebar's groups for this Role (settingsGroups) with
// only the pages whose name, group name or search words (`settingsFind.<key>`, the plain words a Member would type for
// what the page does), as the interface language gives them (`t`), hold every word typed, compared as
// lib/arabic-search.mjs reads them. Each word may sit in a different field ("invite members" is a word of what Members
// does and its name), as the one search box matches a setting (#1476), so both find the same pages. A group named by the
// search keeps all its pages ("Engine" finds Subscription and models, and Usage), and a group left with none is left
// out. A page the Role may not open is never among them, so a search cannot tell it exists; an empty search is every
// group the Role sees.
export function findGroups(query, role, t, installOwner = false) {
  const wanted = searchFold(query ?? '');
  const groups = settingsGroups(role, installOwner);
  if (!wanted) return groups;
  const typed = wanted.split(' ').filter(Boolean);
  const found = (group, [key, label]) => {
    const fields = searchFold(`${t(label)} ${group.label ? t(group.label) : ''} ${t(`settingsFind.${key}`)}`);
    return typed.every(word => fields.includes(word));
  };
  return groups.map(group => ({ ...group, sections: group.sections.filter(section => found(group, section)) }))
    .filter(group => group.sections.length);
}

// The pages a search finds, in the sidebar's order.
export const findSections = (query, role, t, installOwner = false) => findGroups(query, role, t, installOwner).flatMap(group => group.sections);

// The rows that leave Settings for a page of their own instead of opening a section in it (#869).
export const leavingSections = new Set();

// The pages a person reads but never starts on: the Business lines are a Viewer's only Company page, so a Viewer still
// starts on Agents (#1157).
const notFirst = new Set(['lines', 'members']);

// The section a request opens: the one asked for when this person may see it, else their first one. A row that leaves
// Settings is never one.
export function pickSection(requested, role, installOwner = false) {
  const list = visibleSections(role, installOwner).filter(([key]) => !leavingSections.has(key));
  return list.find(([key]) => key === requested)?.[0] ?? list.find(([key]) => !notFirst.has(key))[0];
}

// The message key of a section asked for that this person may not open, so Settings names it above the section it
// opens instead (#3402): a Viewer sent to Apps reads that Apps is not theirs rather than landing on the Agents with no
// word. A section they have, none asked, an unknown key or a row that leaves Settings names none.
export function refusedSection(requested, role, installOwner = false) {
  const asked = settingsSections.find(([key]) => key === requested);
  if (!asked || leavingSections.has(asked[0]) || pickSection(requested, role, installOwner) === requested) return null;
  return asked[1];
}

// The address of one Settings page state. The bare /settings address is the page itself: on a phone its list of
// sections, and on a computer the first one too (#3950).
export function settingsHref(slug, section, extra = {}) {
  const query = new URLSearchParams();
  // One Agent's page is ?agent=<id> alone: an address with one parameter survives being passed through a shell.
  if (!(section === 'agents' && extra.agent)) query.set('section', section);
  for (const [name, value] of Object.entries(extra)) if (value) query.set(name, value);
  const text = query.toString();
  return `/c/${slug}/settings${text ? `?${text}` : ''}`;
}

// The shape of a Skill's name a Skill page accepts (#181, #2066): the same name the Engine makes its folder from.
export const skillNamePattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;

// One learned Skill's page (#181, #2066): its address for a reader whose Role opens Learning, and nothing for a Viewer
// or for a name the page would not accept, so the row stays plain text.
export function learningSkillHref(slug, role, skill) {
  return skill && visibleSections(role).some(([key]) => key === 'learning') && skillNamePattern.test(skill.name)
    ? settingsHref(slug, 'learning', { agent: skill.agent, skill: skill.name }) : undefined;
}

// "Open company knowledge" in an Agent's memory (#192): the Company knowledge section of Settings for everyone who may
// see it, and nothing for a Viewer, whom visibleSections keeps out of the Company's sections.
export function companyKnowledgeHref(slug, role) {
  return visibleSections(role).some(([key]) => key === 'knowledge') ? settingsHref(slug, 'knowledge') : undefined;
}

// The page one Activity log line opens (#3370), for a Role that may open it: an App, a Routine's row in Settings, an
// Agent's page (its Advanced settings tab for an Engine setting) or a Member's row in the Members page. A line whose
// thing is gone carries no link at all (lib/activity-log-read.ts drops it), so a missing page is never offered.
export function activityLogHref(slug, role, link) {
  if (!link || !slug || !role) return undefined;
  const opens = key => visibleSections(role).some(([name]) => name === key);
  if (link.kind === 'app') return opens('apps') ? settingsHref(slug, 'apps', { app: link.key }) : undefined;
  if (link.kind === 'routine') return opens('routines') ? settingsHref(slug, 'routines', { agent: link.agent, routine: link.id }) : undefined;
  if (link.kind === 'agent') return opens('agents') ? settingsHref(slug, 'agents', { agent: link.id, ...(link.tab === 'advanced' && roleAtLeast(role, 'owner') ? { tab: 'advanced' } : {}) }) : undefined;
  if (link.kind === 'member') return opens('members') ? `${settingsHref(slug, 'members')}#member-${link.id}` : undefined;
  return undefined;
}

// The tab an Agent's page opens (#193): Settings is the page's own address, and Memory is the same address with
// `tab=memory`, so a link, a test or a reload reaches the same tab. Advanced settings (`tab=advanced`, #1211) is an
// Administrator's alone: for anyone else the address opens Settings, as their page offers no such tab.
// The tabs an Agent's page offers this reader, in order.
export const agentTabs = (owner = false) => owner === true ? ['settings', 'memory', 'advanced'] : ['settings', 'memory'];
export const agentTab = (value, owner = false) => agentTabs(owner).includes(value) ? value : 'settings';

// The element the page gives the focus to once it is drawn: the open tab, as the reference's sov-agent does.
export const agentTabFocus = tab => `sov-tab-${tab}`;

// The heading of an Agent's Tools and skills group (#2063): the search box opens the Agent's page at this id, and the
// page draws the group with it, so the browser scrolls there and focuses it.
export const agentToolsAnchor = 'set-h-tools';

// The main Agent first, then the others in the order given (the sidebar's order, lib/sidebar.mjs).
export const agentsMainFirst = agents => [...agents.filter(agent => agent.is_default), ...agents.filter(agent => !agent.is_default)];

// The Agent whose memory the Company knowledge card opens (#193, #2067): the main Agent when the reader sees it, else the
// first Agent they see; none when they see no Agent.
export const memoryAgent = agents => agents.find(agent => agent.is_default) ?? agents[0] ?? null;

// Token use and cost of one company in the period read (#347, #3369), from its rows of managedUsage: the tokens and
// sessions Hermes counted, the Engine's estimated and actual cost in dollars (null when any profile's cost is unknown),
// and how many profiles it could not be asked about.
export function usageTotals(rows, company) {
  const totals = { tokens: 0, sessions: 0, cost: 0, actual: 0, unknown: 0 };
  let costKnown = true, actualKnown = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    // A profile the Engine did not answer has null costs as well as null tokens: its share is unknown, never zero, so
    // the cost is read before the token guard can skip it (#3369).
    if (row.cost === null || row.cost === undefined) costKnown = false; else totals.cost += row.cost;
    if (row.actual === null || row.actual === undefined) actualKnown = false; else totals.actual += row.actual;
    if (row.input === null || row.output === null || row.sessions === null) { totals.unknown += 1; continue; }
    totals.tokens += row.input + row.output;
    totals.sessions += row.sessions;
  }
  return { ...totals, cost: costKnown ? totals.cost : null, actual: actualKnown ? totals.actual : null };
}

// The models one company's Agents ran on in the period (#32), each model's own counts and the Engine's estimated cost
// added across the profiles that used it, tokens first. Hermes merges auxiliary usage into these rows, so this table
// stands alone and is never summed into usageTotals above (#3369: its cost can pass the total for the same reason).
export function usageModels(rows, company) {
  const byModel = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    // A profile the Engine did not answer has no model rows: the table would be a subtotal, so it is not shown (#3369).
    if (!row.models) { complete = false; continue; }
    for (const model of row.models) {
      const seen = byModel.get(model.model) ?? { model: model.model, input: 0, output: 0, sessions: 0, cost: 0, known: true };
      seen.input += model.input;
      seen.output += model.output;
      seen.sessions += model.sessions;
      if (model.cost === null || model.cost === undefined) seen.known = false; else seen.cost += model.cost;
      byModel.set(model.model, seen);
    }
  }
  if (!complete) return null;
  return [...byModel.values()].map(({ known, ...model }) => ({ ...model, cost: known ? model.cost : null }))
    .sort((a, b) => (b.input + b.output) - (a.input + a.output) || a.model.localeCompare(b.model));
}

// The Engine's per-day rows of one company (#3369, #3996), each calendar day's sessions, tokens, API calls and estimated
// cost added across its profiles, newest first. A profile whose days the Engine did not answer makes the whole table
// null, never a subtotal; an answered empty list is an empty table. A day whose cost one profile did not answer reads
// as unknown.
export function usageDays(rows, company) {
  const byDay = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (!row.daily) { complete = false; continue; }
    for (const day of row.daily) {
      const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
      if (typeof day.day !== 'string' || !number(day.sessions) || !number(day.input) || !number(day.output) || !number(day.apiCalls)) { complete = false; continue; }
      const seen = byDay.get(day.day) ?? { day: day.day, sessions: 0, cost: 0, input: 0, output: 0, apiCalls: 0, known: true };
      seen.sessions += day.sessions; seen.input += day.input; seen.output += day.output; seen.apiCalls += day.apiCalls;
      if (day.cost === null || day.cost === undefined) seen.known = false; else seen.cost += day.cost;
      byDay.set(day.day, seen);
    }
  }
  if (!complete) return null;
  return [...byDay.values()].map(({ known, ...day }) => ({ ...day, cost: known ? day.cost : null }))
    .sort((a, b) => b.day.localeCompare(a.day));
}

// Total API calls the Engine reported for one company in the period (#3996), added across its profiles: null when a
// profile did not answer or did not report API calls, never a subtotal or a guessed zero.
export function usageApiCalls(rows, company) {
  let total = 0, known = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (row.input === null || row.output === null || row.sessions === null) { known = false; continue; }
    if (typeof row.apiCalls !== 'number' || !Number.isFinite(row.apiCalls)) { known = false; continue; }
    total += row.apiCalls;
  }
  return known ? total : null;
}

// The Skills one company's Agents leaned on in the period (#3996), each once with its loads and edits added across the
// profiles, most used first. A profile whose Skills breakdown the Engine did not answer makes the whole list null, never
// a subtotal; an answered empty list is an empty list.
export function usageSkills(rows, company) {
  const bySkill = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (!Array.isArray(row.skills)) { complete = false; continue; }
    for (const skill of row.skills) {
      const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
      if (!skill || typeof skill.skill !== 'string' || !number(skill.views) || !number(skill.edits) || !number(skill.total)) { complete = false; continue; }
      const seen = bySkill.get(skill.skill) ?? { skill: skill.skill, views: 0, edits: 0, total: 0, lastUsed: null };
      seen.views += skill.views; seen.edits += skill.edits; seen.total += skill.total;
      if (skill.lastUsed && (!seen.lastUsed || skill.lastUsed > seen.lastUsed)) seen.lastUsed = skill.lastUsed;
      bySkill.set(skill.skill, seen);
    }
  }
  if (!complete) return null;
  return [...bySkill.values()].sort((a, b) => b.total - a.total || a.skill.localeCompare(b.skill));
}

// The tools one company's Agents called in the period (#3996), each once with its calls added across the profiles, most
// called first and its share of all calls when the Engine reported any. Null when a profile's tools breakdown is missing.
export function usageTools(rows, company) {
  const byTool = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (!Array.isArray(row.tools)) { complete = false; continue; }
    for (const tool of row.tools) {
      const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
      if (!tool || typeof tool.tool !== 'string' || !number(tool.count)) { complete = false; continue; }
      const seen = byTool.get(tool.tool) ?? { tool: tool.tool, count: 0 };
      seen.count += tool.count;
      byTool.set(tool.tool, seen);
    }
  }
  if (!complete) return null;
  const listed = [...byTool.values()].sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool));
  const all = listed.reduce((sum, tool) => sum + tool.count, 0);
  return listed.map(tool => ({ ...tool, percentage: all > 0 ? Math.round(tool.count / all * 1000) / 10 : null }));
}

// The hours of the day one company's Agents started sessions in (#4041), added across its profiles: 24 counts, or null
// when a profile's hour counts are unknown, never a partial histogram.
export function usageHours(rows, company) {
  const hours = Array(24).fill(0);
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    const counts = row.hours;
    if (!Array.isArray(counts) || counts.length !== 24 || counts.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) { complete = false; continue; }
    for (let hour = 0; hour < 24; hour++) hours[hour] += counts[hour];
  }
  return complete ? hours : null;
}

// The hour of a 24-count histogram with the most runs (#4041), or null when it has none; ties keep the earlier hour.
export function usageBusiestHour(hours) {
  if (!Array.isArray(hours) || hours.length !== 24) return null;
  let busiest = null;
  for (let hour = 0; hour < 24; hour++) if (hours[hour] > 0 && (busiest === null || hours[hour] > hours[busiest])) busiest = hour;
  return busiest;
}

// How many whole days one company has gone without a failed run (#4041), across its profiles: the least of the
// profiles that had a failed run (the most recent failure), or `failedRun: false` when none did; null when a profile's
// failed-turn read is unknown, never an invented number.
export function usageStreak(rows, company) {
  let complete = true, failed = false, days = null;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (typeof row.failedRun !== 'boolean' || row.failedRun && (typeof row.streak !== 'number' || !Number.isFinite(row.streak) || row.streak < 0)) { complete = false; continue; }
    if (!row.failedRun) continue;
    failed = true;
    days = days === null ? row.streak : Math.min(days, row.streak);
  }
  if (!complete) return null;
  return failed ? { days, failedRun: true } : { days: null, failedRun: false };
}

// A cost in English: the Engine counts dollars, so the currency it names stays the dollar (#3369).
export const usageMoney = (value, locale) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(value);

// The Agent whose profile used the most tokens of one company in the period; null when Hermes answered for none of its
// profiles.
export function usageHeaviest(rows, company) {
  const counted = rows.filter(row => row.company_id === company && row.input !== null && row.output !== null);
  return counted.reduce((top, row) => !top || row.input + row.output > top.input + top.output ? row : top, null);
}

// Whether the period holds nothing to show: no tokens, sessions or per-model rows, and no profile Hermes could not be
// asked about, whose unknown usage is worth showing (#32, the empty period).
// A usage read to keep (#900, ADR 0030): every profile's usage known. A profile the Engine did not answer for reads as
// unknown (nulls), which makes the whole read a failed one, so the browser keeps its last good read and reads again.
export function usageRead(rows) {
  return Array.isArray(rows) && rows.every(row => row.input !== null && row.output !== null && row.sessions !== null);
}

export function usageEmpty(rows) {
  return !rows.some(row =>
    (row.input !== null && row.output !== null && row.sessions !== null && row.input + row.output + row.sessions > 0)
    || (typeof row.cost === 'number' && row.cost > 0)
    || (row.models ?? []).some(model => model.input + model.output + model.sessions > 0)
    || row.input === null);
}

// When the Settings page's reads started (#661): a setting saved after this time stays on the page as saved
// (app/settings-saved.ts), so a save never reads the whole window again.
export const pageReadAt=()=>Date.now();
