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
