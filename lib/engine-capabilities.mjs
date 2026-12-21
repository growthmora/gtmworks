import { searchFold } from './arabic-search.mjs';
import { settingsHref, visibleSections } from './settings-sections.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { agentPageHref } from './agent-page.mjs';

// Settings › Everything the Engine can do (#3707; design-reference-layout/app/r7-hermes.js, inventory AGENTS-HERMES.md
// part 2): every capability of the pinned Engine, in the inventory's order under its eight headings, with where it lives
// in gtmworks. A row is `shown` at its home, `held` off for every Agent by the decision that names it (ADR 0018, 0021,
// 0036, 0040, 0042, 0062), or `partly` shown today, with the home it has and the slice of #3707 that finishes it. The words are
// the engine-capabilities area's (`cap.<id>` the capability, `capGroup.<group>` its heading).
//
// A home is one of: `{settings:<section>}` a Settings page, `{agent:<tab>}` a tab of the main Agent's page (`anchor` a
// heading on it), `{advanced:true}` the main Agent's every Engine setting, or `{path:<path>}` a page of the Company.

/** @typedef {{settings?:string,agent?:string,anchor?:string,advanced?:true,path?:string}} CapabilityHome */
/** @typedef {{id:string,state:'shown'|'partly'|'held',home:CapabilityHome,adr?:string,slice?:string}} Capability */

// The later slices of #3707, in the order they land (Hermes, answering on #3707).
export const capabilitySlices = ['surfaces'];
// The decisions that hold a capability off for every Agent.
export const capabilityAdrs = ['0018', '0021', '0036', '0040', '0042', '0062'];

const shown = (id, home) => ({ id, state: 'shown', home });
const partly = (id, home, slice) => ({ id, state: 'partly', home, slice });
// A held row is named, with its decision, among the Held for every Agent rows of the Agent's Tools tab, at its own anchor.
export const heldAnchor = id => `held-${id}`;
const held = (id, adr) => ({ id, state: 'held', home: { agent: 'tools', anchor: heldAnchor(id) }, adr });

/** @type {[string, Capability[]][]} */
export const capabilityGroups = [
  ['memory', [
    shown('memory', { agent: 'memory' }),
    shown('memorySwitches', { agent: 'memory', anchor: 'mw-h' }),
    held('writeApproval', '0062'),
    shown('memoryProviders', { agent: 'memory', anchor: 'lm-h' }),
    shown('selfReview', { settings: 'learning' }),
    shown('refine', { agent: 'learning', anchor: 'lt-h' }),
    shown('learn', { agent: 'learning', anchor: 'lt-h' }),
    shown('journey', { agent: 'learning', anchor: 'lj-h' }),
    shown('curator', { agent: 'learning', anchor: 'cu-h' })]],
  ['skills', [
    shown('skills', { agent: 'learning' }),
    shown('ownSkills', { settings: 'learning' }),
    shown('skillsHub', { path: 'skills' }),
    shown('bundles', { agent: 'learning', anchor: 'lb-h' }),
    shown('skillScan', { path: 'skills' }),
    shown('sharedSkills', { settings: 'knowledge' })]],
  ['scheduled', [
    shown('jobs', { settings: 'routines' }),
    shown('jobModel', { settings: 'routines' }),
    // A Routine's "How it runs" (app/routine-options.tsx), on its row in Settings and on the Agent's Routines tab.
    shown('jobTiming', { settings: 'routines' }),
    shown('jobDelivery', { settings: 'routines' }),
    shown('watchers', { agent: 'routines' }),
    shown('blueprints', { settings: 'routines' }),
    shown('loops', { agent: 'routines', anchor: 'dp-rt-chat-h' })]],
  ['sessions', [
    shown('sessions', { path: 'conversations' }),
    shown('sessionSearch', { path: 'conversations' }),
    shown('recall', { agent: 'tools' }),
    shown('chatControls', { path: 'chat' }),
    shown('branch', { path: 'chat' }),
    shown('goals', { path: 'chat' }),
    shown('todo', { path: 'chat' }),
    partly('planMode', { path: 'chat' }, 'surfaces'),
    shown('moa', { settings: 'models' }),
    shown('compression', { agent: 'settings', anchor: 'aw-ctx-h' }),
    partly('contextGauge', { path: 'chat' }, 'surfaces'),
    partly('export', { path: 'conversations' }, 'surfaces'),
    partly('checkpoints', { agent: 'files' }, 'surfaces'),
    partly('snapshots', { settings: 'backup' }, 'surfaces'),
    shown('autoArchive', { agent: 'settings', anchor: 'set-h-conversations' }),
    shown('import', { path: 'conversations' }),
    partly('emergencyStop', { agent: 'tools' }, 'surfaces')]],
  ['models', [
    shown('providers', { settings: 'models' }),
    shown('accounts', { settings: 'models' }),
    shown('fallback', { settings: 'models' }),
    shown('agentModel', { agent: 'settings' }),
    shown('sideJobs', { settings: 'models' }),
    // Custom endpoints wait on the closing slice's decision (asked on #3707); the local models half is ADR 0018's.
    partly('localModels', { settings: 'models' }, 'surfaces'),
    partly('chatModel', { path: 'chat' }, 'surfaces'),
    shown('soul', { agent: 'settings' }),
    shown('personality', { agent: 'settings', anchor: 'aw-pers-h' }),
    shown('timeZone', { agent: 'settings', anchor: 'aw-tz-h' }),
    shown('promptCaching', { agent: 'settings', anchor: 'aw-ctx-h' })]],
  ['tools', [
    shown('webSearch', { settings: 'tools' }),
    shown('webBackend', { settings: 'tools' }),
    shown('xSearch', { settings: 'models' }),
    shown('vision', { settings: 'models' }),
    shown('images', { settings: 'models' }),
    shown('video', { settings: 'tools' }),
    shown('terminal', { agent: 'tools' }),
    held('commandsRun', '0040'),
    shown('clarify', { agent: 'tools' }),
    shown('computerUse', { agent: 'activity' }),
    held('browser', '0042'),
    held('liveChrome', '0042'),
    held('vault', '0042'),
    shown('subAgents', { settings: 'models' }),
    partly('subAgentRouting', { settings: 'models' }, 'surfaces'),
    shown('running', { path: 'chat' }),
    held('codeWork', '0018'),
    shown('mcp', { settings: 'apps' }),
    held('mcpFilters', '0021'),
    shown('connections', { settings: 'apps' }),
    shown('kanban', { path: 'work/kanban' }),
    partly('swarm', { agent: 'tasks' }, 'surfaces'),
    partly('kanbanAlerts', { path: 'work/kanban' }, 'surfaces'),
    shown('agentsTalk', { path: 'team' }),
    held('botRoom', '0042'),
    shown('approvals', { agent: 'tools' }),
    shown('approvalPolicy', { agent: 'tools', anchor: 'sa-h' }),
    partly('egress', { agent: 'tools' }, 'surfaces')]],
  ['voice', [
    shown('speechToText', { settings: 'voice' }),
    shown('readAloud', { agent: 'settings' }),
    held('ttsFiles', '0042'),
    shown('liveVoice', { settings: 'your-voice' })]],
  ['surfaces', [
    held('gateways', '0036'),
    partly('webhooks', { agent: 'tools' }, 'surfaces'),
    partly('pairing', { settings: 'hermes' }, 'surfaces'),
    partly('editors', { settings: 'apps' }, 'surfaces'),
    held('desktop', '0042'),
    held('plugins', '0040'),
    partly('meetings', { settings: 'apps' }, 'surfaces'),
    partly('hooks', { settings: 'hermes' }, 'surfaces'),
    partly('quickCommands', { agent: 'settings' }, 'surfaces'),
    partly('profiles', { path: 'agents' }, 'surfaces'),
    partly('insights', { settings: 'usage' }, 'surfaces'),
    shown('limits', { settings: 'models' }),
    partly('logs', { settings: 'hermes' }, 'surfaces'),
    partly('doctor', { settings: 'hermes' }, 'surfaces'),
    shown('backup', { settings: 'backup' }),
    partly('configEditor', { advanced: true }, 'surfaces'),
    shown('urlSafety', { agent: 'tools', anchor: 'sn-h' }),
    partly('monitoring', { advanced: true }, 'surfaces'),
    partly('pets', { settings: 'profile' }, 'surfaces'),
    partly('training', { settings: 'hermes' }, 'surfaces')]],
];

export const capabilities = capabilityGroups.flatMap(([, rows]) => rows);

// The rows a search keeps, under their headings, compared as every search in gtmworks reads words: each word typed is in
// the capability's name or its heading. A heading left with none is left out; an empty search is every row.
/** @param {string} query @param {(key:string)=>string} t */
export function findCapabilities(query, t) {
  const typed = searchFold(query ?? '').split(' ').filter(Boolean);
  return capabilityGroups.map(([group, rows]) => /** @type {[string, Capability[]]} */([group, typed.length
    ? rows.filter(row => { const words = searchFold(`${t(`cap.${row.id}`)} ${t(`capGroup.${group}`)}`); return typed.every(word => words.includes(word)); })
    : rows])).filter(([, rows]) => rows.length);
}

// Where a row's home is for this reader, or undefined when their Role does not open it (a Settings page they may not
// see, an Agent page with no main Agent they see), so the row names its home without a way in.
/** @param {CapabilityHome} home @param {{slug:string,role:string,installOwner?:boolean,main?:string|null}} reader */
export function capabilityHref(home, { slug, role, installOwner = false, main = null }) {
  if (home.settings) return visibleSections(role, installOwner).some(([key]) => key === home.settings) ? settingsHref(slug, home.settings) : undefined;
  if (home.path) return `/c/${slug}/${home.path}`;
  if (!main) return undefined;
  if (home.advanced) return roleAtLeast(role, 'owner') ? `${agentPageHref(slug, main, 'settings')}?view=advanced` : agentPageHref(slug, main, 'settings');
  const href = agentPageHref(slug, main, home.agent);
  return home.anchor ? `${href}#${home.anchor}` : href;
}
