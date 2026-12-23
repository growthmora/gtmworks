import { subscriptionNames as brand } from './subscription-providers.mjs';
// The names the Administrator gives the Company's Providers (#618; GLOSSARY: Provider). A subscription is named by the Engine's
// id for its account (lib/engine/providers.mjs readSubscriptionAccounts) and a key by `key` beside its provider, so two of one
// kind read apart. The database keeps only the name, in the Provider's one row beside its place and its switch
// (provider_order, #940; lib/provider-order.mjs); every Member reads it under row-level security, and name_provider checks
// the Administrator itself, so a Manager, any other Member or another Company's person changes nothing, whatever reaches the
// route. A removed Provider's name goes with its row (forgetProviderOrder). No credential passes through here.

// The Engine's id of a provider, as its pool and its env rows name it.
export const providerId=/^[a-z0-9][a-z0-9._-]{0,63}$/;
const provider=providerId;
// The Engine's id of one credential pool entry: the identity of a subscription account (the Engine driver, lib/engine/).
export const accountId=/^[A-Za-z0-9_-]{1,64}$/;
const account=accountId;
// The account a key is named by: a Company holds one key per provider.
export const keyAccount='key';
export const nameLimit=60;
/** @param {string} provider @param {string} account */
export const nameKey=(provider,account)=>`${provider}:${account}`;
/** Which account a sign-in the Engine took out of its pool was (#4438, #4488): it leaves with no id, so it is the one account
 * the Administrator named, ordered or switched (`kept`, by nameKey) that the pool (`held`, its ids) lacks, when there is one such.
 * @param {string} provider @param {string[]} kept @param {(string|null)[]} held @returns {string|null} */
export function droppedAccount(provider,kept,held) {
 const gone=[...new Set(kept)].filter(key=>key.startsWith(`${provider}:`)).map(key=>key.slice(provider.length+1)).filter(id=>id!==keyAccount&&!held.includes(id));
 return gone.length===1?gone[0]:null;
}

// Every Provider's name of the Company, by nameKey; an empty object when none is set or the read failed, so each reads
// under its kind's own name.
/** @param {any} db @param {string} company @returns {Promise<Record<string,string>>} */
export async function readProviderNames(db,company) {
 try {
  const {data,error}=await db.from('provider_order').select('provider,account,name').eq('company_id',company);
  if(error||!Array.isArray(data)) return {};
  return Object.fromEntries(data.filter(row=>typeof row?.name==='string').map(row=>[nameKey(row.provider,row.account),row.name]));
 } catch { return {}; }
}

// The name an account reads under in Settings, by its place among its provider's accounts (from 1; 0 when the Engine no
// longer lists it): the Administrator's, or its kind's with its place (ChatGPT, ChatGPT 2). A provider gtmworks has no kind's name
// for reads as its id.
/** @param {Record<string,string>} names @param {string} provider @param {string} account @param {number} place */
export function placedName(names,provider,account,place) {
 const own=names[nameKey(provider,account)];
 if(own) return own;
 const kind=Object.hasOwn(brand,provider)?brand[/** @type {keyof typeof brand} */(provider)]:provider;
 return place>1?`${kind} ${place}`:kind;
}

const refusals={'42501':[403,'providerNotAllowed'],'22023':[400,'providerNameInvalid']};
// The Administrator names a Provider, or gives back its kind's name with an empty one.
/** @param {any} db @param {{company:string,provider:unknown,account:unknown,name:unknown}} change */
export async function renameProvider(db,{company,provider:slug,account:id,name}) {
 if(typeof slug!=='string'||!provider.test(slug)||typeof id!=='string'||!account.test(id)||typeof name!=='string') return {status:400,body:{error:'providerNameInvalid'}};
 const given=name.trim();
 if(given.length>nameLimit||/[\u0000-\u001f\u007f]/.test(given)) return {status:400,body:{error:'providerNameInvalid'}};
 const {error}=await db.rpc('name_provider',{c:company,provider:slug,account:id,name:given});
 if(!error) return {status:200,body:{name:given||null}};
 const [status,code]=refusals[/** @type {keyof typeof refusals} */(error.code)]||[502,'providerNameFailed'];
 return {status,body:{error:code}};
}
