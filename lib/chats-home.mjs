// Where a Company opens (#3701, #4510): the main Agent's Team chat, or its first Agent's. `/c/<slug>` and `/c/<slug>/chats`,
// where every sign-in lands, only send a person on to it; drawing the Company's page first to say so (the reader, the
// Company's page reads and the Shell) held the chat's own page back by all of them. One read by the person's own session
// answers it, under the same policies, and the chat's page checks who asks again. Null when there is no Agent they see, no
// such Company for them, or no answer: the Company's page then says what it always did.

/** @param {{id:string,is_default:boolean|null}[]|null|undefined} agents by name @returns {string|null} */
const mainOf=agents=>(agents?.find(agent=>agent.is_default)??agents?.[0])?.id??null;

/** The slug an address that only opens Chats names, or null. @param {string} pathname */
export function chatsHomeOf(pathname) {
 const slug=/^\/c\/([^/]+)(?:\/chats)?\/?$/.exec(pathname)?.[1];
 try { return slug?decodeURIComponent(slug):null; } catch { return null; }
}

/** The path of the Team chat the Company opens on. @param {any} db the reader's own session @param {string} slug @returns {Promise<string|null>} */
export async function chatsHome(db,slug) {
 try {
  const {data,error}=await db.from('hermes_agents').select('id,is_default,companies!inner(slug)').eq('companies.slug',slug).order('name');
  const id=error?null:mainOf(data);
  return id?`/c/${encodeURIComponent(slug)}/team/${id}`:null;
 } catch { return null; }
}
