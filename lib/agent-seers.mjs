import { orderMembers, roleAtLeast, roleNames } from './member-roles.mjs';

/** @param {{data:any,error:unknown}} result */
const rows = ({ data, error }) => { if (error) throw error; return data || []; };

// PostgREST answers 1,000 rows at most (supabase/config.toml max_rows), and a short answer is not an error: a Company's
// Members and an Agent's access rows are read a page at a time, in a stable order, so no Member's switch or row is
// left out of the count (#1548).
const page = 1000;
/** @param {() => any} query a fresh query, ordered @returns {Promise<any[]>} */
async function every(query) {
 const all = [];
 for (let from = 0; ; from += page) {
  const got = rows(await query().range(from, from + page - 1));
  all.push(...got);
  if (got.length < page) return all;
 }
}

/**
 * @typedef {{person:string,name:string,role:string,on:boolean}} Seer
 * @typedef {{seen:'admins'|'everyone'|'some',count:number|null,members:Seer[]|null}} AgentSeers
 */

/**
 * Who sees an Agent, as its "Agent made" card says it (#1548): Administrators always (agent_visible_to), another Member
 * through an access row. A reader who may choose (Manager and up, set_agent_visible's own rule) reads the Members who are
 * not Administrators and each one's row, so the card counts them and draws a switch for each; anyone else is told only
 * what agent_audience answers every reader, which names and counts no one (#1455). The card of the main Agent, seen by
 * everyone, says so with nothing to choose. An Agent the reader does not see answers null, and a refused read throws.
 * @param {import("@supabase/supabase-js").SupabaseClient} db
 * @param {{company:string,agent:string,choose:boolean}} facts
 * @returns {Promise<AgentSeers|null>}
 */
export async function agentSeers(db, { company, agent, choose }) {
 if (!choose) {
  const [row] = rows(await db.rpc('agent_audience', { c: company, agent }));
  // A reader who is not an Administrator sees the Agent, so it is never Administrators only for them.
  return row ? { seen: row.everyone ? 'everyone' : 'some', count: null, members: null } : null;
 }
 const [found] = rows(await db.from('hermes_agents').select('id,is_default').eq('company_id', company).eq('id', agent));
 if (!found) return null;
 if (found.is_default) return { seen: 'everyone', count: null, members: null };
 const [members, access] = await Promise.all([
  every(() => db.from('members').select('person_id,role,people(name)').eq('company_id', company).is('removed_at', null).neq('role', 'owner').order('person_id')),
  every(() => db.from('member_agent_access').select('person_id').eq('company_id', company).eq('agent_id', agent).order('person_id')),
 ]);
 const on = new Set(access.map(/** @param {{person_id:string}} row */ row => row.person_id));
 const seers = orderMembers(members).map(/** @param {any} member */ member => ({ person: member.person_id, name: member.people?.name || '', role: member.role, on: on.has(member.person_id) }));
 return { ...seenBy(seers), members: seers };
}

/**
 * The card's words for a list of Members who are not Administrators, as their switches stand: none of them sees it,
 * every one does, or some, counted.
 * @param {{on:boolean}[]} members
 * @returns {{seen:'admins'|'everyone'|'some',count:number|null}}
 */
export function seenBy(members) {
 const count = members.filter(member => member.on).length;
 if (!count) return { seen: 'admins', count: null };
 return count === members.length ? { seen: 'everyone', count: null } : { seen: 'some', count };
}

/**
 * The Members who see an Agent, Administrators included, for those allowed to manage access (#3486). Every active
 * Member is named, with their Role and whether they see the Agent; the main Agent is seen by every one of them. A
 * reader who may not manage access reads nothing here: the action that calls this is a Manager's alone.
 * @param {import("@supabase/supabase-js").SupabaseClient} db
 * @param {{company:string,agent:string}} facts
 * @returns {Promise<AgentSeers|null>}
 */
export async function agentSeersPage(db, { company, agent }) {
 const [found] = rows(await db.from('hermes_agents').select('id,is_default').eq('company_id', company).eq('id', agent));
 if (!found) return null;
 const members = await every(() => db.from('members').select('person_id,role,people(name)').eq('company_id', company).is('removed_at', null).order('person_id'));
 const all = orderMembers(members).map(/** @param {any} member */ member => ({ person: member.person_id, name: member.people?.name || '', role: member.role, on: found.is_default === true }));
 if (found.is_default) return { seen: 'everyone', count: null, members: all };
 const access = await every(() => db.from('member_agent_access').select('person_id').eq('company_id', company).eq('agent_id', agent).order('person_id'));
 const on = new Set(access.map(/** @param {{person_id:string}} row */ row => row.person_id));
 for (const member of all) if (roleAtLeast(member.role, 'owner') || on.has(member.person)) member.on = true;
 return { ...seenBy(all.filter(member => !roleAtLeast(member.role, 'owner'))), members: all };
}

/**
 * The Company's Members as the main Agent's team read answers them (#3371): each one's name, Role and the Agents they may
 * talk to, read the way agent_visible_to decides. An Administrator talks to every Agent; another Member to the main
 * Agent and the Agents chosen for them. Only a name, a Role and Agent names leave here: never an email, an id or a
 * sign-in. Agents main first and by name, as the read lists them; Members Administrators first, as the Team table does.
 * A refused read throws, so the caller answers that the Members could not be read rather than none.
 * @param {import("@supabase/supabase-js").SupabaseClient} db
 * @param {{company:string}} facts
 * @returns {Promise<{name:string,role:string,agents:string[]}[]>}
 */
export async function teamMembers(db, { company }) {
 const [members, agents, access] = await Promise.all([
  every(() => db.from('members').select('person_id,role,people(name)').eq('company_id', company).is('removed_at', null).order('person_id')),
  every(() => db.from('hermes_agents').select('id,name,is_default').eq('company_id', company).order('id')),
  every(() => db.from('member_agent_access').select('person_id,agent_id').eq('company_id', company).order('person_id')),
 ]);
 const listed = agents
  .map(/** @param {any} agent */ agent => ({ id: agent.id, name: String(agent.name || ''), main: agent.is_default === true }))
  .sort((a, b) => Number(b.main) - Number(a.main) || a.name.localeCompare(b.name));
 /** @type {Map<string,Set<string>>} */
 const chosen = new Map();
 for (const row of access) {
  if (!chosen.has(row.person_id)) chosen.set(row.person_id, new Set());
  chosen.get(row.person_id).add(row.agent_id);
 }
 return orderMembers(members).map(/** @param {any} member */ member => ({
  name: member.people?.name || '',
  role: roleNames[member.role] || 'Member',
  agents: listed
   .filter(agent => roleAtLeast(member.role, 'owner') || agent.main || chosen.get(member.person_id)?.has(agent.id))
   .map(agent => agent.name),
 }));
}
