// One Agent's page in the Agents place (#3707; design-reference-layout: app/agents.js, AG.tabs). The rail's Agents
// opens the list at /c/<slug>/agents; an Agent's page is /c/<slug>/agents/<id>, and each of its tabs has its own
// address, /c/<slug>/agents/<id>/<tab>, so a link, a test or a reload reaches the same tab. Every Role sees the nine
// tabs; what a Role may change inside a tab is that tab's own parts' to say, as the server checks it again.
export const agentPageTabs = ['activity', 'tasks', 'files', 'memory', 'routines', 'tools', 'learning', 'log', 'settings'];

export const pickAgentPageTab = value => agentPageTabs.includes(value) ? value : 'activity';

// The list, an Agent's page, or one of its tabs. Activity is the page's first tab, so it is the Agent's own address.
export function agentPageHref(slug, agent, tab) {
  const list = `/c/${slug}/agents`;
  if (!agent) return list;
  const page = `${list}/${encodeURIComponent(agent)}`;
  return tab && tab !== 'activity' ? `${page}/${tab}` : page;
}

// The parts of an address after /agents: none is the list, one is an Agent, two an Agent and a tab. Anything else is
// no page (null), so it answers "not found" rather than opening another tab.
export function agentPageAddress(parts) {
  if (!parts || !parts.length) return { agent: null, tab: 'activity' };
  if (parts.length > 2 || (parts[1] !== undefined && !agentPageTabs.includes(parts[1]))) return null;
  return { agent: parts[0], tab: pickAgentPageTab(parts[1]) };
}

// An old address of an Agent's page inside Settings (#4130): Settings › Agents › an Agent moved to the Agent's own page.
// `tab=memory` opens its Memory tab and `tab=advanced` its Advanced settings; any other or no tab opens its Settings tab.
export function legacyAgentHref(slug, query) {
  const agent = query?.agent;
  if (!agent || (query.section !== undefined && query.section !== 'agents')) return null;
  if (query.tab === 'memory') return agentPageHref(slug, agent, 'memory');
  if (query.tab === 'advanced') return `${agentPageHref(slug, agent, 'settings')}?view=advanced`;
  return agentPageHref(slug, agent, 'settings');
}

// The old Settings fragments of an Agent's Tools and skills group, and the tab that holds each now (#4130): the Agent's
// own page draws Skills on Learning and Apps, Tools and permissions on Tools.
export const legacyAgentAnchors = { 'set-h-skills': 'learning', 'set-h-tools': 'tools' };

// Each tab's name in the interface (the agents-place area), for the tablist and for a row of Everything the Engine can do
// that names the tab it lives on.
export const agentPageTabLabels = {
  activity: 'agentsPlaceTabActivity', tasks: 'agentsPlaceTabTasks', files: 'agentsPlaceTabFiles', memory: 'agentsPlaceTabMemory',
  routines: 'agentsPlaceTabRoutines', tools: 'agentsPlaceTabTools', learning: 'agentsPlaceTabLearning', log: 'agentsPlaceTabLog', settings: 'agentsPlaceTabSettings',
};
