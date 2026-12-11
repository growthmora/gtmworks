import { searchFold } from './arabic-search.mjs';

// What else reaches a service the Connect apps search found no App for (#2515): the Skills the reader's Agents have
// switched on whose name or description (the Skill's own SKILL.md header, read from the Engine, never copied) holds what
// was typed. The comparison is the Apps search's (lib/arabic-search.mjs), with a name's dashes and underscores read as
// spaces, so «google workspace» finds `google-workspace`.
/** @typedef {{id:string,name:string,skills:{name:string,description:string,shared:boolean}[]|null}} ReachAgent */
/** @typedef {{name:string,description:string,shared:boolean,agents:{id:string,name:string}[]}} ReachingSkill */
const fold = (/** @type {string} */ text) => searchFold(text).replace(/[-_]+/g, ' ');

/**
 * Each matching Skill once, in the order the Agents list them, with the Agents that have it.
 * @param {ReachAgent[]} agents
 * @param {string} query
 * @returns {ReachingSkill[]}
 */
export function skillsReaching(agents, query) {
  const needle = fold(query);
  if (!needle) return [];
  /** @type {Map<string, ReachingSkill>} */
  const found = new Map();
  for (const agent of agents) for (const skill of agent.skills ?? []) {
    if (!fold(`${skill.name} ${skill.description}`).includes(needle)) continue;
    const held = found.get(skill.name);
    if (!held) found.set(skill.name, { name: skill.name, description: skill.description, shared: skill.shared, agents: [{ id: agent.id, name: agent.name }] });
    else if (!held.agents.some(each => each.id === agent.id)) held.agents.push({ id: agent.id, name: agent.name });
  }
  return [...found.values()];
}
