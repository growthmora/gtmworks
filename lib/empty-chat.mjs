import { ownerNames } from './company-owners.mjs';
import { worksWith } from './agent-details.mjs';

/** @param {{data:any[]|null,error:unknown}} result */
const rows = ({ data, error }) => { if (error) throw error; return data || []; };

/**
 * Which empty chat an Agent shows its reader, as far as the database decides it (#170; design-reference: emptyChatHTML).
 * The active Owners are read only for a reader who is told whom to ask for an Agent: a fresh main Agent's first-run line (`asks`, #17, #1012), or
 * the main Agent's empty chat of anyone but an Administrator. An Agent other than the main one is new to a reader with no Conversation with it
 * (row-level security shows only the reader's own); whom it works with the database answers for any reader (agent_audience,
 * #1455), since only an Administrator reads other Members' access rows. Every read the database refuses fails the chat rather than draw it wrong.
 * @param {import("@supabase/supabase-js").SupabaseClient} db
 * @param {{company:string,agent:string,me:string,main:boolean,fresh:boolean,alone:boolean,owner:boolean,asks:boolean}} facts
 */
export async function emptyChatFacts(db, { company, agent, me, main, fresh, alone, owner, asks }) {
 const owners = !owner && (asks || (main && !fresh)) ? await ownerNames(db, company) : [];
 if (fresh) return { state: 'fresh', owners };
 // Only an Administrator adds an Agent (decision 0074, point 8): anyone else reads the main Agent as a Member, told whom
 // to ask, in a Company worked alone too, which may still have a Manager (#1202).
 if (main) return { state: 'main', reader: owner ? 'owner' : 'member', owners };
 // Whom it works with is asked beside the count, but only a new Agent's chat draws it, so only that chat fails on it.
 const audience = alone ? Promise.resolve(null) : db.rpc('agent_audience', { c: company, agent }).then(rows);
 audience.catch(() => {});
 const written = await db.from('conversations').select('id', { count: 'exact', head: true }).eq('company_id', company).eq('agent_id', agent).eq('person_id', me)
  .then(/** @param {{count:number|null,error:unknown}} result */ ({ count, error }) => { if (error) throw error; return count ?? 0; });
 if (written) return { state: 'known', owners };
 const audienceRows = await audience;
 // No row is no failed read: the Agent was removed, or hidden from the reader, since the page listed it (#5232).
 if (audienceRows && !audienceRows.length) return { state: 'gone', owners };
 const facts = audienceRows?.[0];
 return { state: 'new', works: worksWith({ alone, others: !!facts?.others, everyone: !!facts?.everyone }), owners };
}
