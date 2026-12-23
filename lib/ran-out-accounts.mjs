// Which accounts ran out on a Conversation's Turn (#731, a Run's until #1511). The pinned Engine's failed Turn names no account: the first one
// names only its provider's kind, every later one nothing at all. So when a Turn ends for want of an account, the
// Conversation's live read (app/api/conversation-live) asks what each account the Agent runs on can do now
// (lib/engine/providers.mjs readAccountStates, #4482): only one out of usage is named. The pool's own mark is not enough: it
// stays on an account after its reset until the next Run, and stands for a refused sign-in too. Each is named with its place among its
// provider's accounts as the Engine's root pool lists them (the place an unnamed one reads by: ChatGPT 2, as Settings
// names it), beside the provider of the Agent's own model (GET /api/profiles), whose accounts alone the Conversation
// names; nothing of it is kept (#883).
// Only provider ids, entry ids and places leave here: never a label, a token preview or a count. Nothing read is an
// error: a pool, a state or a profile that cannot be read names no account, and the Turn's end is told as before.

/** @typedef {{provider:string,account:string,place:number}} RanOut */
/** @param {import('./engine/handle.mjs').CompanyEngine} engine the Turn's Company's @param {string|null|undefined} profile its Agent's
 * @returns {Promise<{ownProvider:string|null,accounts:RanOut[]}>} */
export async function ranOutAccounts(engine,profile) {
 // The pool and every profile's model are read on the Engine's root profile.
 const root=/** @type {NonNullable<ReturnType<typeof engine.on>>} */(engine.on('default'));
 const [listed,states,models]=await Promise.all([root.providers.accounts().catch(()=>null),
  (profile?engine.on(profile):root)?.providers.accountStates().catch(()=>null),profile?root.models.ofProfiles([profile]).catch(()=>null):null]);
 const own=models?.state==='found'?models.models?.[/** @type {string} */(profile)]?.provider:null;
 const accounts=listed?.state==='found'&&Array.isArray(listed.accounts)?listed.accounts:[];
 const out=(/** @type {{provider:string,account:string}} */ row)=>!!states?.accounts?.some(each=>each.provider===row.provider&&each.account===row.account&&each.state==='quota');
 return {ownProvider:typeof own==='string'&&own?own:null,
  accounts:accounts.flatMap((row,at)=>out(row)?[{provider:row.provider,account:row.account,
   place:accounts.slice(0,at).filter(before=>before.provider===row.provider).length+1}]:[])};
}
