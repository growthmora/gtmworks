// What several of the app's reads ask first, read once for all that ask with the same database client (#4510): who is
// signed in and their own row (lib/supabase.ts, #5781), their Role in a Company, the Agents they see and the Engine as
// they see it. A client shares only when it was made for one request that only reads (lib/one-request.mjs), so an answer
// goes no further than that request and the person whose cookie it brought, and is let go with the client. Any other
// client shares nothing: each caller reads for itself, as ever.
/** @type {WeakMap<object,Map<string,unknown>>} */
const shared=/** @type {any} */(globalThis)[Symbol.for('gtmworks.sharedReads')]??=new WeakMap();
/** @template {object} T @param {T} db @returns {T} */
export const sharesReads=db=>{ shared.set(db,new Map()); return db; };
/** What `read` answers, asked once for `key` of a client that shares. @template T @param {object} db @param {string} key @param {()=>T} read @returns {T} */
export function once(db,key,read) {
 const held=shared.get(db);
 if(!held) return read();
 if(!held.has(key)) held.set(key,read());
 return /** @type {T} */(held.get(key));
}
/** The person's own row as an active Member of a Company, with their Role: `data` null when they are none.
 * @param {any} db @param {string} company @param {string} person @returns {Promise<{data:{role:string}|null,error:unknown}>} */
export const memberRole=(db,company,person)=>once(db,`role:${company}:${person}`,async()=>await db.from('members').select('role').eq('company_id',company).eq('person_id',person).is('removed_at',null).maybeSingle());
