import { locale } from '@/lib/i18n.mjs';
import { markOf as letterOf } from '@/lib/app-mark.mjs';
import { dateFormatter, dayOf } from '@/lib/activity-log.mjs';
import { entryId } from '@/lib/provider-entry.mjs';
import type { CompanySignIns, SubscriptionAccount, SubscriptionState } from '@/lib/company-sign-in.mjs';
import { droppedAccount, keyAccount, nameKey } from '@/lib/provider-names.mjs';
import { inOrder, providerOn, type Placed } from '@/lib/provider-order.mjs';
import { subscriptionById, subscriptionIds as subscriptions, type SubscriptionProvider } from '@/lib/subscription-providers.mjs';
import type { AnsweringAccount } from '@/lib/agents-answering.mjs';

// The Company's connected accounts, as Settings › Providers lists them (#617, #618, #619, #2705): each subscription
// account the Engine holds and each key the Company gave, in the Owner's order, with its name, its switch and whether
// the Engine's credential pool found it out of usage. The status part, the accounts' rows and the model pickers all read
// this one list, so they never disagree on an account's state.

// `needsAddress`: a key held for a provider that also needs an address gtmworks does not set (lib/engine/providers.mjs).
export type KeyRow={provider:string,label:string,set:boolean,needsAddress?:true};
// `account` is the Engine's id of a subscription account, or `key` for a key: what the Provider's name is kept by.
// `own` is its kind's own name, which it reads under until the Owner names it. A subscription the Engine lists no account
// for (an older sign-in left on an Agent's profile, or a list the Engine did not answer) is one row for its provider.
// `on` is the Owner's switch (#619): off, the Provider stays connected and is skipped. `out`: the pool found it out of
// usage (#2702), or its sign-in ended (`dead`); null when that could not be read, or is still on its first read (`reading`, #4660). A provider's only sign-in that the Engine
// dropped (#4488) has no account and is `dead` with the state `notConnected`.
export type Entry={id:string,kind:'subscription'|'key',provider:string,account:string|null,name:string,own:string,state:SubscriptionState|'set',exhausted:boolean,out:boolean|null,reading?:true,dead?:true,on:boolean,email?:string|null,older?:true,stateOlder?:true,needsAddress?:true};

// How much of an account's usage is spent (#3707; lib/engine/models.mjs readUsage): the windows the Engine read for it,
// null when it could not read them now, `reading` while the new account's own usage is being read after a sign-in or
// removal (#4163), undefined when it says nothing of it (a provider without a usage read, or usage too old to show). A
// provider's own windows are its one account's, so they are given only to its one entry.
type UsageWindow={label:string,used:number,resets:string|null,account:boolean};
export type UsageState=UsageWindow[]|null|'reading';
export type ProvidersUsage={providers:Record<string,UsageState>,accounts:Record<string,UsageState>};
export function usageOf(entry:Entry,entries:Entry[],usage:ProvidersUsage|null|undefined):UsageState|undefined {
 if(!usage) return undefined;
 if(entry.kind==='subscription'&&entry.account&&Object.hasOwn(usage.accounts,entry.account)) return usage.accounts[entry.account];
 return entries.filter(found=>found.provider===entry.provider).length===1?usage.providers[entry.provider]:undefined;
}
// A window this spent is nearly out: the row says so before the account stops.
export const nearlyOut=90;

// The list is in the Owner's order (#619): each Provider the Owner placed in its place, then the rest in the Engine's own
// order, a signed-in subscription before a key (agent/credential_pool.py _normalize_pool_priorities, v0.23.0) and
// accounts of one kind as the Engine lists them, so a Provider connected after the last ordering comes last. A second
// account of one kind reads as its kind's name and its place among the Engine's: ChatGPT 2. `keysOut` is the keys found
// out of usage: null when they could not be read, `reading` while their first read is on its way (#4660).
export type KeysOut=string[]|null|'reading';
export function entriesOf(t:(key:string)=>string,signIns:CompanySignIns['signIns'],accounts:SubscriptionAccount[]|null|undefined,keys:KeyRow[]|null,names:Record<string,string>,order:Record<string,Placed>,keysOut:KeysOut=null):Entry[] {
 const signed=subscriptions.flatMap((provider):Entry[]=>{
  if(!signIns) return [];
  const own=t(subscriptionById[provider].message);
  if(signIns[provider].dead) {
   const dropped=droppedAccount(provider,[...Object.keys(names),...Object.keys(order)],[]);
   return [{id:entryId('subscription',provider),kind:'subscription' as const,provider,account:null,name:(dropped&&names[nameKey(provider,dropped)])??own,own,state:signIns[provider].state,exhausted:false,out:true,dead:true,on:providerOn(order,{provider,account:dropped})}];
  }
  if(signIns[provider].state==='notConnected') return [];
  const held=(accounts??[]).filter(row=>row.provider===provider);
  if(signIns[provider].state!=='connected'||!held.length) return [{id:entryId('subscription',provider),kind:'subscription' as const,provider,account:null,name:own,own,state:signIns[provider].state,exhausted:false,out:accounts==null?null:false,on:true}];
  return held.map((row,at)=>{ const placed=at?`${own} ${at+1}`:own;
   return {id:`sub-${provider}-${row.account}`,kind:'subscription' as const,provider,account:row.account,name:names[nameKey(provider,row.account)]??placed,own:placed,state:'connected' as const,exhausted:!!row.exhausted,out:!!row.dead||row.exhausted,...row.dead?{dead:row.dead}:{},on:providerOn(order,{provider,account:row.account}),...('email' in row?{email:row.email??null}:{}),...(row.older?{older:true as const}:{}),...(row.stateOlder?{stateOlder:true as const}:{})}; });
 });
 const held=(keys??[]).filter(row=>row.set).map(row=>{ const out=Array.isArray(keysOut)?keysOut.includes(row.provider):null;
  return {id:entryId('key',row.provider),kind:'key' as const,provider:row.provider,account:keyAccount,name:names[nameKey(row.provider,keyAccount)]??row.label,own:row.label,state:'set' as const,exhausted:!!out,out,...keysOut==='reading'?{reading:true as const}:{},...row.needsAddress?{needsAddress:true as const}:{},on:providerOn(order,{provider:row.provider,account:keyAccount})}; });
 return inOrder([...signed,...held],order);
}
export const tileOf=(entry:{kind:Entry['kind'],provider:string,name:string}):{key:string,mark:string}=>({key:entry.kind==='subscription'?subscriptionById[entry.provider as SubscriptionProvider].logo:entry.provider,mark:entry.kind==='subscription'?'':letterOf(entry.name)});
export const partial=(state:Entry['state'])=>state==='mainAgentOnly'||state==='someAgentsOnly';
// What the status part reads of each account: its provider, its switch and whether it is out. A sign-in only some Agents hold
// (the main Agent's alone, or a few) is not known to serve any one Agent, so it is never read as a working account. A key is
// each Agent's own copy (`key`), judged for an Agent from its own profile's pool when that was read (#3406). Its switch takes
// its models out of the lists they are chosen from and reaches no Agent: only a subscription's is given to the Engine
// (lib/provider-switches.mjs), so an Agent on a switched-off key still answers on it, and stops when the key goes.
export const answeringAccounts=(entries:Entry[]):AnsweringAccount[]=>entries.map(entry=>({provider:entry.provider,on:entry.on||entry.kind==='key',out:partial(entry.state)?null:entry.out,...entry.dead?{dead:true}:{},...entry.kind==='key'?{key:true}:{},...entry.reading?{reading:true}:{}}));
// Every provider the Company connects through gtmworks: an Agent on one of them with no account left is said to be removed.
export const knownProviders=(keys:KeyRow[]|null)=>[...subscriptions,...(keys??[]).map(row=>row.provider)];
// A provider's name in the person's words: its account's, else its subscription's or its key's own, else the Engine's.
export function providerName(t:(key:string)=>string,provider:string|null,entries:Entry[],keys:KeyRow[]|null,fallback?:string):string {
 if(!provider) return fallback??'';
 const entry=entries.find(found=>found.provider===provider);
 if(entry) return entry.kind==='subscription'?t(subscriptionById[provider as SubscriptionProvider].message):entry.name;
 if(Object.hasOwn(subscriptionById,provider)) return t(subscriptionById[provider as SubscriptionProvider].message);
 return keys?.find(row=>row.provider===provider)?.label??fallback??provider;
}

// A time the Engine gave: the hour alone when it is today, the weekday and hour within the next six days, and the day
// and month with the hour for anything further away or already past on another day. The hour and the days are those of
// `zone`, the reader's (`useZone`, drawn by `ReaderLine`, app/agent-made.tsx; undefined: the browser's own), never the
// machine's that draws the page (#4660).
export function clockOf(at:string|number,zone:string|undefined,now=Date.now()):string {
 const date=new Date(at); if(Number.isNaN(date.getTime())) return '';
 const day=(time:Date)=>Date.parse(dayOf(time.toISOString(),zone));
 const days=Math.round((day(date)-day(new Date(now)))/86400000);
 const format:Intl.DateTimeFormatOptions=days===0?{hour:'numeric',minute:'2-digit'}
  :days>0&&days<=6?{weekday:'short',hour:'numeric',minute:'2-digit'}
  :{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'};
 return dateFormatter(locale,{...format,timeZone:zone}).format(date);
}
// What a part says around the time it names, if any: drawn with that time by `ReaderLine`, or read as one text in `zone`.
export type Said={at:string|number|null,words:(time:string)=>string};
export const textOf=({at,words}:Said,zone:string|undefined)=>words(at===null?'':clockOf(at,zone));
// How long until that time (or since it): "in 3 hours". It reads the time now, so it is drawn only once the page has hydrated.
export function fromNowOf(at:string|number,now=Date.now()):string {
 const ms=new Date(at).getTime()-now; if(!Number.isFinite(ms)) return '';
 const format=new Intl.RelativeTimeFormat(locale,{numeric:'auto'});
 const minutes=Math.round(ms/60000);
 if(Math.abs(minutes)<60) return format.format(minutes,'minute');
 const hours=Math.round(minutes/60);
 return Math.abs(hours)<48?format.format(hours,'hour'):format.format(Math.round(hours/24),'day');
}
