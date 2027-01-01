import { searchFold } from './arabic-search.mjs';
import { meant } from '../addons/plan-board/public/meant.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { agentPageHref } from './agent-page.mjs';
import { cardAddress } from './card-address.mjs';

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
  // The sign-ins the Agents use on sites (#5403, ADR 0098): an Administrator's alone, as saving one is.
  ['sign-ins', 'settingsSignIns', 'lock', true, 'agents', 'owner'],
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
  const groups = settingsGroups(role, installOwner);
  if (!searchFold(query ?? '')) return groups;
  const found = (group, [key, label], words) => {
    const fields = searchFold(`${t(label)} ${group.label ? t(group.label) : ''} ${t(`settingsFind.${key}`)}`);
    return searchFold(words).split(' ').filter(Boolean).every(word => fields.includes(word));
  };
  const typed = meant(query, words => groups.some(group => group.sections.some(section => found(group, section, words))));
  return groups.map(group => ({ ...group, sections: group.sections.filter(section => found(group, section, typed)) }))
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
  const query = new URLSearchParams([['section', section]]);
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
// Agent's page (its Advanced settings tab for an Engine setting), a Member's row in the Members page, or a Task on its own Kanban
// board, which every Role reads (#5283). A line whose
// thing is gone carries no link at all (lib/activity-log-read.ts drops it), so a missing page is never offered.
export function activityLogHref(slug, role, link) {
  if (!link || !slug || !role) return undefined;
  const opens = key => visibleSections(role).some(([name]) => name === key);
  if (link.kind === 'app') return opens('apps') ? settingsHref(slug, 'apps', { app: link.key }) : undefined;
  if (link.kind === 'routine') return opens('routines') ? settingsHref(slug, 'routines', { agent: link.agent, routine: link.id }) : undefined;
  if (link.kind === 'agent') return opens('agents') ? `${agentPageHref(slug, link.id, 'settings')}${link.tab === 'advanced' && roleAtLeast(role, 'owner') ? '?view=advanced' : ''}` : undefined;
  if (link.kind === 'member') return opens('members') ? `${settingsHref(slug, 'members')}#member-${link.id}` : undefined;
  if (link.kind === 'task') return cardAddress(slug, link.id, link.board);
  if (link.kind === 'chat') return `/c/${slug}/conversations/${link.id}`;
  if (link.kind === 'team') return `/c/${slug}/team/${link.agent}`;
  return undefined;
}

// The heading of an Agent's Tools group (#2063): the search box opens the Agent's page at this id, and the page draws
// the group with it, so the browser scrolls there and focuses it.
export const agentToolsAnchor = 'set-h-tools';

// The Agent whose memory the Company knowledge card opens (#193, #2067): the main Agent when the reader sees it, else the
// first Agent they see; none when they see no Agent.
export const memoryAgent = agents => agents.find(agent => agent.is_default) ?? agents[0] ?? null;

// When the Settings page's reads started (#661): a setting saved after this time stays on the page as saved
// (app/settings-saved.ts), so a save never reads the whole window again.
export const pageReadAt=()=>Date.now();
