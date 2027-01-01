'use client';
import { askedAgain, lostAsk } from './sign-in-followed';
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { AppTile } from '@/components/app-tile';
import { entryId } from '@/lib/provider-entry.mjs';
import { pollHeader } from '@/lib/person-use.mjs';
import { SettingsIcon } from './settings-icons';
import { toast } from './toast';
import { ArchiveConfirm } from './archive-confirm';
import type { CompanySignIns, SubscriptionAccount, SubscriptionState } from '@/lib/company-sign-in.mjs';
import { nameLimit } from '@/lib/provider-names.mjs';
import type { Placed } from '@/lib/provider-order.mjs';
import { subscriptionById, subscriptionIds as subscriptions, type SubscriptionProvider } from '@/lib/subscription-providers.mjs';
import { agentsAnswering, type AnsweringAgent } from '@/lib/agents-answering.mjs';
import { answeringAccounts, clockOf, entriesOf, fromNowOf, knownProviders, nearlyOut, partial, textOf, tileOf, usageOf, type Entry, type KeyRow, type KeysOut, type ProvidersUsage, type Said, type UsageState } from './settings-accounts';
import { useSettingsRedraw } from './settings-redraw';
import { ReaderLine, useZone } from './agent-made';
import { AgentsOlder } from './agents-older';
import { useVisitState } from './visit-state';
import { RowChevron } from './row-opener';
import { named } from '@/addons/plan-board/public/meant.mjs';
import { focusBack, useFocusNext, whileSaving } from './while-saving';
import { SettingsReadAgain } from './settings-read-again';

export type Named={agent:string|null,name:string|null};
export type ProviderKeysData={keys:KeyRow[]|null,waiting:Named[]|null,leftover:(Named&{providers:string[]})[]|null,unknown:Named[]|null};
// Each Provider's models, by the Provider's id (lib/provider-models.mjs); null when unread.
// served: the provider itself said it serves this model to the key (#643).
export type ProviderModelsData=Record<string,{model:string,served?:true}[]>;

// The Company's connected accounts (#617, spec #611, redesigned by #2705; GLOSSARY: Provider): every subscription the
// Company signed in to and every API key it holds inline, each with its brand's own mark, its name, its state in words
// (Working, Hit its limit · back at …, Not sure of its state, Off), its kind, when it is back, how much of its usage is
// spent, which Agents run on it now, its switch and place in the failover order, its name, Sign in again or Change the
// key, its models, and Remove the account, which asks first and names the Agents that will stop. The last row adds an
// account, in a dialog with a search box and a grid of providers. Nothing here carries a secret: a subscription is a
// state the server read from the Company's own Engine (#384, ADR 0018), a key is a yes or no (lib/provider-keys.mjs),
// and a key the Owner types goes straight to the route that hands it to the Engine, then leaves the page. Every change
// goes through the routes that check the Owner again. Each subscription account is a Provider of its own (#618), and a
// switched-off Provider keeps its sign-in or key, so switching it on needs no new sign-in (#619).

type ProvidersSubscriptions={available:boolean,signIns:CompanySignIns['signIns'],accounts?:SubscriptionAccount[]|null,keysOut?:KeysOut,noEngine:boolean};
// Each subscription shows its product's mark and its name, both as lib/subscription-providers.mjs describes it (#1081).
const stateText:Record<SubscriptionState,string>={connected:'signInConnected',mainAgentOnly:'signInMainAgentOnly',someAgentsOnly:'signInSomeAgentsOnly',notConnected:'signInNotConnected'};

// An account's state in words (#2705), with its dot: switched off, partly connected (an older sign-in), out of usage
// (back at the time the Engine gives), signed out (its provider ended the sign-in, and only a new one brings it back), not known (its pool could not be read), still being checked (#4660: no words, as the status part above says it), nearly out (a window that stops the whole
// account is `nearlyOut` spent, #3707), or working.
// `answeredAt` is when the Engine last answered the read of the accounts; `usage` is the account's windows (usageOf).
type AccountState=Said&{dot:''|'part'|'off'|'out'};
export function accountState(t:(key:string,...values:string[])=>string,entry:Entry,limits:Record<string,string>|null,answeredAt=0,usage?:UsageState):AccountState {
 const said=(key:string,dot:AccountState['dot'],...values:string[]):AccountState=>({at:null,words:()=>t(key,...values),dot});
 if(!entry.on) return said('providersOff','off');
 if(partial(entry.state)) return said('providersPartly','part');
 if(entry.dead) return said('providersSignedOut','out');
 if(entry.out) { const back=limits?.[entry.provider]; return back?{at:back,words:time=>t('providersLimitUntil',time),dot:'out'}:said('providersLimit','out'); }
 if(entry.reading) return {at:null,words:()=>'',dot:'off'};
 if(entry.out===null) return answeredAt?{at:answeredAt,words:time=>t('providersUnsureSince',time),dot:'part'}:said('providersUnsure','part');
 const most=Math.max(-1,...(Array.isArray(usage)?usage:[]).filter(window=>window.account).map(window=>window.used));
 if(most>=nearlyOut) return said('providersNearlyOut','part',String(most));
 return said('providersWorking','');
}

export function CompanyProviders({company,companyName,owner,subscriptions:subs,keys,models=null,names={},order:read={},agents=[],agentsKnown=true,limits=null,usage=null,usageReadAt=0,refreshingUsage=false,onRefreshUsage,answeredAt=0,unsureSaid=false,adding:addingShown,onAdding}:{company:string,companyName:string,owner:boolean,
 subscriptions:ProvidersSubscriptions,keys:ProviderKeysData|null,models?:ProviderModelsData|null,names?:Record<string,string>,order?:Record<string,Placed>|null,
 agents?:AnsweringAgent[],agentsKnown?:boolean,limits?:Record<string,string>|null,usage?:ProvidersUsage|null,usageReadAt?:number,refreshingUsage?:boolean,onRefreshUsage?:()=>void,answeredAt?:number,unsureSaid?:boolean,adding?:string|null|false,onAdding?:(provider:string|null|false)=>void}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw(); const zone=useZone();
 // An order the database did not answer is unread, never every Provider on: the list keeps the Engine's order and no
 // place or switch is drawn or changed until it is read.
 const order=read??{};
 const entries=entriesOf(t,subs.signIns,subs.accounts,keys?.keys??null,names,order,subs.keysOut??null);
 // The Providers that take a place: each the Engine lists by its own id (an older sign-in it lists no account for has none).
 const placed=entries.filter(entry=>entry.account);
 // A saved move waits for the page to read the new order before another is taken, from any Provider's details, so no
 // move is made from the list as it was: `ordering` is the order the last move saved, cleared once the list reads it (or
 // after a while, should the read never come).
 const [ordering,setOrdering]=useState<string|null>(null);
 const placedNow=placed.map(entry=>entry.id).join(' ');
 if(ordering!==null&&ordering===placedNow) setOrdering(null);
 useEffect(()=>{ if(ordering===null) return; const late=setTimeout(()=>setOrdering(null),10000); return ()=>clearTimeout(late); },[ordering]);
 const gate={waiting:ordering!==null,saved:setOrdering,unread:read===null};
 // Whether the Add an account dialog is open (false: closed; null: open on its grid; a provider: open on that provider's
 // step). The page holds it when the status part opens it too; a list drawn alone holds its own. It outlives a remount of
 // the list, where a section is reached again or the tree above it changes (app/visit-state.ts), as does the list last
 // seen; a save's redraw keeps them (tests/drawn-without-reload.ts, #3160).
 const [ownAdding,setOwnAdding]=useVisitState<string|null|false>(`pv-adding-own:${company}`,false);
 const adding=addingShown!==undefined?addingShown:ownAdding; const setAdding=onAdding??setOwnAdding;
 // An account the Owner just connected from the dialog closes it and brings the account, now inline in the list, into view.
 const listed=entries.map(entry=>entry.id).join(' ');
 const [seen,setSeen]=useVisitState(`pv-seen:${company}`,listed);
 const [fresh,setFresh]=useState<string|null>(null);
 if(seen!==listed) {
  setSeen(listed);
  const added=entries.find(entry=>!seen.split(' ').includes(entry.id));
  if(added&&adding!==false) { setAdding(false); setFresh(added.id); }
 }
 useEffect(()=>{ if(fresh) document.getElementById(`pv-d-${fresh}`)?.scrollIntoView?.({block:'nearest'}); },[fresh]);
 // The dialog that held the keyboard is gone with it: the new account's first control has it, once (#3518). The page
 // keeps the dialog's state, so it can close a draw after the account is listed, and nothing under it takes the focus.
 const landed=useRef<string|null>(null);
 useEffect(()=>{ if(!fresh||adding!==false||landed.current===fresh) return; landed.current=fresh;
  // A button, never the name's field, which would raise a phone's keyboard.
  focusBack(document.getElementById(`pv-d-${fresh}`)?.querySelector<HTMLElement>('button:not(:disabled), a[href], summary')); },[fresh,adding]);
 const known=knownProviders(keys?.keys??null);
 // The Agents that stop answering if this account goes: those answering now that would not once it is gone. Null when that
 // cannot be known: the Agents or their models are not read now, or an Agent's state is not sure either way.
 const stopsWithout=(entry:Entry)=>{
  if(!agentsKnown) return null;
  const now=agentsAnswering({agents,accounts:answeringAccounts(entries),known,limits,options:null});
  const after=agentsAnswering({agents,accounts:answeringAccounts(entries.filter(found=>found.id!==entry.id)),known,limits,options:null});
  if(after.agents.some(row=>row.state==='unsure'||row.state==='reading')) return null;
  return after.agents.filter(row=>row.state==='stopped'&&now.agents.find(found=>found.id===row.id)?.state!=='stopped').map(row=>({id:row.id,name:row.name}));
 };
 // The account the Engine reaches a provider through first: the first in order that is switched on and not out, or, with
 // none, the first (its Agents wait on it).
 const servingOf=(entry:Entry)=>{ const of=entries.filter(found=>found.provider===entry.provider); return (of.find(found=>found.on&&found.out!==true)??of[0])?.id===entry.id; };
 const waiting=owner?(keys?.waiting??[]).map(item=>item.name||t('settingsModelsAnAgent')):[];
 // The removed keys Agents still hold, one line each with who holds it.
 const left=owner?[...new Set((keys?.leftover??[]).flatMap(item=>item.providers))].map(provider=>({provider,label:keys?.keys?.find(row=>row.provider===provider)?.label??provider,
  names:(keys?.leftover??[]).filter(item=>item.providers.includes(provider)).map(item=>item.name||t('settingsModelsAnAgent')).join(', ')})):[];
 if(subs.noEngine) return <section className="dp-sec" aria-labelledby="md-h-pv" id="md-providers"><h4 className="dp-label" id="md-h-pv"><span>{t('providersConnected')}</span></h4>
  <p className="ro-note sov-warn" role="note" id="sub-no-engine"><SettingsIcon name="shield"/><span>{t('noEngine')}</span></p></section>;
 // One state every account shares is said once, beside the heading (#4465), and one the status part above already says
 // (`unsureSaid`: it is not sure the Agents answer) is not said again; each row keeps its own for a screen reader.
 const rows=entries.map(entry=>{ const windows=usageOf(entry,entries,usage); return {entry,windows,older:entry.on&&!!entry.stateOlder,state:accountState(t,entry,limits,answeredAt,windows)}; });
 const shared=rows.length>0&&rows.every(row=>!row.older&&textOf(row.state,zone)===textOf(rows[0].state,zone));
 const said=shared&&unsureSaid&&rows.every(({entry})=>entry.on&&entry.out===null&&!entry.reading&&!entry.dead&&!partial(entry.state));
 const once=shared&&rows.length>1&&!said;
 return <section className="dp-sec" aria-labelledby="md-h-pv" id="md-providers"><h4 className="dp-label" id="md-h-pv"><span>{t('providersConnected')}</span>{' '}<span className="pv-count">{entries.length}{once&&!rows[0].entry.reading&&<> · <span className={`pv-dot${rows[0].state.dot?` pv-dot--${rows[0].state.dot}`:''}`} aria-hidden="true"/><span id="pv-shared"><ReaderLine {...rows[0].state} format={clockOf}/></span></>}</span></h4>
  <ul className="panel-card pv-list" aria-labelledby="md-h-pv">
   {rows.map(({entry,windows,older,state})=><li key={entry.id} className="pv-item">
     <div className="panel-row pv-row" id={`pv-row-${entry.id}`}>
      <AppTile app={tileOf(entry)}/>
      <span className="panel-row__text"><span className="panel-row__t"><bdi>{entry.name}</bdi></span>
       {entry.kind==='subscription'&&entry.email!==undefined&&<span className="panel-row__d pv-row__email" id={`pv-row-${entry.id}-email`} title={entry.email??undefined}>{entry.older?<AgentsOlder company={company} onUpdated={()=>redraw.inPlace()}/>:entry.email?<bdi dir="ltr">{entry.email}</bdi>:t('providersEmailUnknown')}</span>}
       <span className={once||said?'sr-only':'panel-row__d'}><span className={`pv-dot${state.dot?` pv-dot--${state.dot}`:''}`} aria-hidden="true"/><span id={`pv-row-${entry.id}-state`}>{older?<AgentsOlder company={company} onUpdated={()=>redraw.inPlace()}/>:<ReaderLine {...state} format={clockOf}/>}</span></span></span>
     </div>
     <div className="pv-detail" id={`pv-d-${entry.id}`} role="region" aria-labelledby={`pv-row-${entry.id}`}>
      <AccountDetail company={company} companyName={companyName} owner={owner} entry={entry} placed={placed} gate={gate} agents={servingOf(entry)?agents:[]} limits={limits} usage={windows}
       usageReadAt={usageReadAt} refreshingUsage={refreshingUsage} onRefreshUsage={onRefreshUsage}
       keyed={(keys?.keys??[]).some(row=>row.set&&row.provider==='anthropic')} stops={()=>stopsWithout(entry)}
       models={models?models[entryId(entry.kind,entry.provider)]??[]:null}/>
     </div>
    </li>)}
   {!entries.length&&subs.signIns&&keys?.keys&&<li><p className="panel-empty" id="pv-none">{t('providersNone')}</p></li>}
   {owner&&<li><button type="button" className="panel-row pv-row pv-row--add" id="pv-row-add" aria-haspopup="dialog" onClick={()=>setAdding(null)}>
    <span className="panel-row__icon"><SettingsIcon name="plus"/></span><span className="panel-row__text"><span className="panel-row__t">{t('providersAdd')}</span></span>
   </button></li>}
  </ul>
  {owner&&adding!==false&&<AddAccount company={company} companyName={companyName} subs={subs} keys={keys} chosen={adding} choose={setAdding} close={()=>setAdding(false)}/>}
  {/* A read that failed is said under the list for every Role, so no Provider reads as absent when it is only unread. */}
  {!subs.signIns&&<p className="set-hint" id="pv-no-profile"><span>{t(subs.available?'signInUnknown':'signInNoProfile')}</span> <SettingsReadAgain/></p>}
  {!keys?.keys&&<p className="set-hint" id="pv-keys-unread"><span>{t(keys?'settingsModelsKeyUnread':'settingsModelsKeyNoEngine')}</span> <SettingsReadAgain/></p>}
  {waiting.length>0&&<ul className="set-hint md-waiting">{waiting.map((name,at)=><li key={at}>{t('settingsModelsKeyWaiting')} <bdi>{name}</bdi></li>)}</ul>}
  {left.map(one=><LeftKey key={one.provider} company={company} {...one}/>)}
  {!owner&&<p className="set-hint">{t('providersOwnerOnly')}</p>}
 </section>;
}

// One account's row, inline: its facts, its switch and place, its name, its sign-in or key, its models and Remove.
function AccountDetail({company,companyName,owner,entry,placed,gate,agents,limits,usage,usageReadAt,refreshingUsage,onRefreshUsage,keyed,stops,models}:{company:string,companyName:string,owner:boolean,entry:Entry,placed:Entry[],gate:Gate,
 agents:AnsweringAgent[],limits:Record<string,string>|null,usage:UsageState|undefined,usageReadAt:number,refreshingUsage:boolean,onRefreshUsage?:()=>void,keyed:boolean,stops:()=>{id:string,name:string}[]|null,models:ProviderModelsData[string]|null}) {
 const {t}=useI18n();
 const back=entry.out?limits?.[entry.provider]:undefined;
 // How far away it is reads the time now, so it is said inside the time, once the page has hydrated and the zone is known.
 const backAt=(at:string|number,zone:string|undefined)=>t('providersBackAtValue',clockOf(at,zone),zone?'':fromNowOf(at));
 // The Agents whose own model runs on this account now: those on its provider, given only to the account the Engine reaches
 // it through first (two ChatGPT accounts never both list one Agent).
 const running=agents.filter(agent=>agent.model?.startsWith(`${entry.provider}/`)).map(agent=>agent.name);
 const id=`pv-d-${entry.id}`;
 return <>
  <div className={`panel-card${entry.kind==='key'?' md-keys':''}`}>
   {entry.out&&!entry.dead&&<Fact label={t('providersBackAt')} id={`${id}-back`}>{back?<ReaderLine at={back} words={time=>time} format={backAt}/>:t('providersBackAtUnknown')}</Fact>}
   {usage!==undefined&&<Fact label={t('providersUsage')} id={`${id}-usage`}><Usage id={id} windows={usage} readAt={usageReadAt} refreshing={refreshingUsage} onRefresh={onRefreshUsage}/></Fact>}
   <Fact label={t('providersRunning')} id={`${id}-agents`}>{running.length>3?<details className="pv-on"><summary className="link-btn">{t(...counted('settingsModelsEachValue',running.length))}<RowChevron/></summary><bdi>{running.join(', ')}</bdi></details>
    :running.length?<bdi>{running.join(', ')}</bdi>:t('providersRunningNone')}</Fact>
   <NameFact company={company} owner={owner} entry={entry}/>
   {entry.kind==='subscription'
    ?<div className="sub-row" id={`sub-${entry.account?`${entry.provider}-${entry.account}`:entry.provider}`}><SubscriptionActions company={company} companyName={companyName} owner={owner} provider={entry.provider as SubscriptionProvider} name={entry.name} state={entry.state as SubscriptionState} dead={!!entry.dead} account={entry.account}
     known={placed.filter(found=>found.provider===entry.provider).map(found=>found.account!)}/></div>
    :entry.needsAddress&&owner?<p className="panel-empty" id={`mdl-key-row-${entry.provider}`}>{t('providersNeedsAddress')}</p>
    :<div className="md-key" id={`mdl-key-row-${entry.provider}`}><KeyActions company={company} owner={owner} row={{provider:entry.provider,label:entry.name,set:true}} out={entry.exhausted}/></div>}
  </div>
  <PlaceFacts company={company} owner={owner} entry={entry} placed={placed} gate={gate}/>
  {entry.kind==='subscription'&&entry.provider==='anthropic'&&entry.state==='connected'&&keyed&&<p className="set-hint" id="sub-anthropic-order">{t('signInKeyFallback')}</p>}
  {owner&&<RemoveAccount company={company} entry={entry} stops={stops}/>}
  <ProviderModels panel={entry.id} models={models}/>
  <Advanced id={id} provider={entry.provider} kind={entry.kind}><p className="set-hint">{entry.kind==='key'?t('settingsModelsKeyWhat'):`${t('signInWhat')} ${t('signInOneAccount')}`}</p></Advanced>
 </>;
}

// How much of the account's usage is spent (#3707): a thin meter for each window the Engine read, with when it resets, the
// one nearly out marked; "not known now" when the Engine could not read it. A window that caps one family of models only
// says so, as spending it never stops the account. Beside the Refresh control is when the usage was last read (#4159).
function Usage({id,windows,readAt,refreshing,onRefresh}:{id:string,windows:UsageState,readAt:number,refreshing:boolean,onRefresh?:()=>void}) {
 const {t}=useI18n();
 return <>
  {windows==='reading'?<span>{t('providersUsageReading')}</span>:windows?<ul className="pv-usage">{windows.map((window,at)=>{ const name=window.account?window.label:t('providersUsageModels',window.label);
   return <li key={`${window.label}-${at}`} className={`pv-usage__w${window.used>=nearlyOut?' is-near':''}`}>
    <span className="pv-usage__t" id={`${id}-usage-${at}`}><bdi>{name}</bdi>{' '}{window.resets?<ReaderLine at={window.resets} words={time=>t('providersUsageResets',String(window.used),time)} format={clockOf}/>:t('providersUsageUsed',String(window.used))}</span>
    <span className="pv-usage__bar" role="meter" aria-labelledby={`${id}-usage-${at}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={window.used}>
     <span className="pv-usage__fill" style={{inlineSize:`${window.used}%`}}/></span>
   </li>; })}</ul>:<span>{t('providersUsageUnknown')}</span>}
  <span className="pv-usage__foot">
   {readAt>0&&<span className="pv-usage__read" id={`${id}-usage-read`}><ReaderLine at={readAt} words={time=>t('providersUsageReadAt',time)} format={clockOf}/></span>}
   <button type="button" className="link-btn pv-usage__refresh" id={`${id}-usage-refresh`} {...whileSaving(refreshing)} aria-busy={refreshing||undefined} onClick={()=>{ if(!refreshing) onRefresh?.(); }}>{t(refreshing?'providersUsageRefreshing':'providersUsageRefresh')}</button>
  </span>
 </>;
}

// A key the Company removed that Agents still hold, as the Engine did not take it from them then: they go on spending it, and
// the account it was of is gone from the list, so this line is where it is removed again.
function LeftKey({company,provider,label,names}:{company:string,provider:string,label:string,names:string}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const remove=async()=>{
  if(busy) return;
  setBusy(true); setError('');
  const answer=await send({company,provider,intent:'remove'});
  setBusy(false);
  if(!answer.ok) setError(answer.error||'keyFailed');
  // The line goes with the key: the focus goes to Add an account (#3518).
  else focusBack(document.getElementById('pv-row-add'),document.getElementById(`pv-left-${provider}`));
  redraw.inPlace();
 };
 return <div className="set-hint" id={`pv-left-${provider}`}><span>{t('settingsModelsKeyLeftover',label)} <bdi>{names}</bdi></span>{' '}
  <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(busy)} aria-label={t('settingsModelsKeyRemoveLabel',label)} onClick={remove}>{t('settingsModelsKeyRemove')}</button>
  {error&&<p className="set-err" role="alert">{t(keyReason(error))}</p>}</div>;
}

// Remove the account (#2705): it asks first, naming each Agent that will stop answering with its face, then takes the
// subscription account off the Engine (that account only, every other one staying, #618) or removes the key.
function RemoveAccount({company,entry,stops}:{company:string,entry:Entry,stops:()=>{id:string,name:string}[]|null}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 // What Remove asks: the Agents that stop, or null when that is not known (it says so, never "no agent stops").
 const [asking,setAsking]=useState<{stops:{id:string,name:string}[]|null}|null>(null); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const focusNext=useFocusNext();
 // A connected subscription the Engine did not list account by account has no Remove: the whole provider's would take
 // every account it holds (#618). An older sign-in left on a profile still has its own.
 if(entry.kind==='subscription'&&entry.state==='connected'&&!entry.account) return null;
 const id=`pv-d-${entry.id}-remove`;
 const remove=async()=>{
  // The dialog leaves with the focus: its button has it while the account is removed (#3518).
  focusNext(()=>document.getElementById(id));
  setAsking(null); setBusy(true); setError('');
  const answer=entry.kind==='subscription'?await ask({company,provider:entry.provider,intent:'disconnect',...(entry.account?{account:entry.account}:{})}).then(found=>({ok:found.ok,error:String(found.body.error||'')}))
   :await send({company,provider:entry.provider,intent:'remove'});
  setBusy(false);
  if(!answer.ok) { setError(answer.error||(entry.kind==='subscription'?'signInFailed':'keyFailed')); return; }
  toast(t('providersRemoved',entry.name));
  focusBack(document.getElementById('pv-row-add'),document.getElementById(id));
  redraw.inPlace();
 };
 return <>
  <div className="set-actions pv-remove"><button type="button" className="btn btn--secondary btn--sm" id={id} {...whileSaving(busy)} aria-label={t('providersRemoveLabel',entry.name)} onClick={()=>{ if(!busy) setAsking({stops:stops()}); }}>{t('providersRemove')}</button></div>
  {error&&<p className="set-err" role="alert">{t(entry.kind==='subscription'?error:keyReason(error))}</p>}
  {asking&&<ArchiveConfirm heading={t('providersRemoveAsk',entry.name)} confirmLabel={t('providersRemove')}
   stops={(asking.stops??[]).map(agent=>({about:agent.id,kind:'run',title:'',agent:agent.name,agent_id:agent.id}))} sentence={(_,name)=>name}
   lead={<p>{asking.stops===null?t('providersRemoveUnknown'):asking.stops.length?t(...counted('providersRemoveStops',asking.stops.length)):t('providersRemoveNoneStop')}</p>}
   confirm={remove} cancel={()=>setAsking(null)}/>}
 </>;
}

// Add an account (#2705): a dialog with a search box and a grid of the providers the Owner can connect, each with its
// logo: either subscription (a second account of one already connected included) and each provider with no key yet.
// Choosing one shows its sign-in or its key field in the dialog; Back returns to the grid.
function AddAccount({company,companyName,subs,keys,chosen,choose,close}:{company:string,companyName:string,subs:ProvidersSubscriptions,keys:ProviderKeysData|null,
 chosen:string|null,choose:(provider:string|null)=>void,close:()=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null);
 const [query,setQuery]=useState('');
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const unkeyed=(keys?.keys??[]).filter(row=>!row.set);
 const tiles=[...(subs.available&&subs.signIns?subscriptions.map(provider=>({provider,kind:'subscription' as const,name:t(subscriptionById[provider].message)})):[]),
  ...unkeyed.map(row=>({provider:row.provider,kind:'key' as const,name:row.label}))];
 const wanted=query.trim().toLocaleLowerCase();
 const shown=wanted?named(tiles,wanted,(tile,words)=>tile.name.toLocaleLowerCase().includes(words)):tiles;
 // A tile is named by its kind and provider, since Anthropic is both a subscription (Claude) and a key: `key:<provider>`
 // for a key, the provider alone for a subscription; a provider alone that has no subscription tile is its key's.
 const tileKey=(tile:{provider:string,kind:'subscription'|'key'})=>tile.kind==='key'?`key:${tile.provider}`:tile.provider;
 const picked=chosen?tiles.find(tile=>tileKey(tile)===chosen)??tiles.find(tile=>tile.provider===chosen)??null:null;
 // Escape closes the dialog, not Settings under it (whose listener is on the document, where React's is).
 return <dialog ref={box} className="gw modal modal--sm pv-add" aria-labelledby="pv-add-title" onClose={close}
  onKeyDown={event=>{ if(event.key==='Escape'&&!event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); event.nativeEvent.stopImmediatePropagation(); box.current?.close(); } }}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="pv-add-title">{t('providersAdd')}</h2></div>
    <button type="button" className="circle-btn" aria-label={t('close')} onClick={()=>box.current?.close()}><SettingsIcon name="x"/></button></header>
   <div className="modal__body">
    {picked?<div className="pv-add__step" id={`pv-add-${picked.kind==='key'?'key-':''}${picked.provider}-step`}>
     {/* The step takes the focus from the tile it replaced (a key's field, drawn after, takes it in turn). */}
     <button type="button" className="link-btn sov-back" autoFocus onClick={()=>choose(null)}><SettingsIcon name="back"/><span>{t('providersAddBack')}</span></button>
     {picked.kind==='subscription'
      ?<div className="panel-card"><div className="sub-row" id={`add-sub-${picked.provider}`}><SubscriptionActions company={company} companyName={companyName} owner provider={picked.provider as SubscriptionProvider} name={picked.name} state={subs.signIns![picked.provider as SubscriptionProvider].state} row/></div>
       <p className="set-hint pv-add__hint">{t('signInWhat')} {t('providersAnotherAccount')} {t('signInOneAccount')}</p></div>
      :<div className="panel-card md-keys"><div className="md-key" id={`mdl-key-row-${picked.provider}`}><KeyActions company={company} owner row={{provider:picked.provider,label:picked.name,set:false}} rowed startOpen/></div>
       <p className="set-hint pv-add__hint">{t('settingsModelsKeyWhat')}</p></div>}
    </div>:<>
     <span className="md-search"><SettingsIcon name="search"/><input className="set-input md-search__input" id="pv-add-search" type="search" autoComplete="off" spellCheck={false} autoFocus value={query}
      placeholder={t('providersAddSearch')} aria-label={t('providersAddSearch')} aria-controls="pv-add-grid" onChange={event=>setQuery(event.target.value)}/></span>
     <ul className="pv-add__grid" id="pv-add-grid">{shown.map(tile=><li key={`${tile.kind}-${tile.provider}`}>
      <button type="button" className="pv-add__tile" id={`pv-add-${tile.kind==='key'?'key-':''}${tile.provider}`} onClick={()=>choose(tileKey(tile))}>
       <AppTile app={tileOf(tile)} size="lg"/><span className="pv-add__name"><bdi>{tile.name}</bdi></span>
       <span className="pv-add__kind">{t(tile.kind==='key'?'providersKey':'providersSubscription')}</span></button></li>)}</ul>
     {!shown.length&&<p className="panel-empty" role="status">{t(tiles.length?'providersAddNone':!subs.signIns?subs.available?'signInUnknown':'signInNoProfile':keys?'settingsModelsKeyUnread':'settingsModelsKeyNoEngine')}</p>}
    </>}
   </div>
  </div>
 </dialog>;
}

// A row of the details: its name facing its value.
const Fact=({label,id,children}:{label:string,id?:string,children:ReactNode})=><div className="panel-row pv-fact"><span className="panel-row__text"><span className="panel-row__d">{label}</span></span><span className="pv-fact__v" id={id}>{children}</span></div>;
// Advanced, closed until opened: whether it is a subscription or a key, what the Engine calls the Provider and how it is
// billed.
function Advanced({id,provider,kind,children}:{id:string,provider:string,kind:Entry['kind'],children?:ReactNode}) {
 const {t}=useI18n();
 return <details className="pv-adv" id={`${id}-adv`}><summary className="link-btn pv-adv__s"><SettingsIcon name="forward"/><span>{t('providersAdvanced')}</span></summary>
  <div className="panel-card">
   <Fact label={t('providersKind')} id={`${id}-kind`}>{t(kind==='key'?'providersKey':'providersSubscription')}</Fact>
   <Fact label={t('providersEngineId')}><code className="pv-code" dir="ltr" translate="no">{provider}</code></Fact>
  </div>
  {children}
 </details>;
}

type Gate={waiting:boolean,saved:(order:string)=>void,unread:boolean};
// What a refused order or switch says: the route's codes (app/api/provider-order).
const orderReason=(code:string)=>code==='providerNotAllowed'?'providersOrderNotAllowed':'providersOrderError';
// The Provider's place in the Company's list and its switch (#619). The Owner moves it one place up or down, the whole
// list then saved as it now reads, and switches it off or on again; its sign-in or key stays in the Engine either way.
// Every other Member reads both. The switch shows its new state at once and goes back, with a line, when it was not kept.
// A Provider with no place (an older sign-in the Engine lists no account for) has neither.
function PlaceFacts({company,owner,entry,placed,gate}:{company:string,owner:boolean,entry:Entry,placed:Entry[],gate:Gate}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [turned,setTurned]=useState<boolean|null>(null);
 const up=useRef<HTMLButtonElement>(null); const down=useRef<HTMLButtonElement>(null);
 // A switch the server now reads as asked is the server's again.
 if(turned!==null&&turned===entry.on&&!busy) setTurned(null);
 const at=placed.findIndex(found=>found.id===entry.id);
 // A move keeps the focus on the button pressed: while a move is saved and read back the buttons only say they wait
 // (aria-disabled), so the focus stays. A move to either end disables
 // that button once the page reads the new order: the focus then goes to the other one, which only that read enables.
 const [refocus,setRefocus]=useState<'up'|'down'|null>(null);
 useEffect(()=>{
  const target=refocus==='up'?up.current:refocus==='down'?down.current:null;
  if(target&&!target.disabled) { target.focus(); setRefocus(null); }
 },[refocus,at,busy]);
 if(!entry.account||at<0) return null;
 const on=turned??entry.on;
 const id=`pv-d-${entry.id}-place`;
 if(gate.unread) return <>
  <h6 className="pv-group" id={`${id}-h`}>{t('providersOrder')}</h6>
  <div className="panel-card"><p className="panel-empty" id={`${id}-unread`}><span>{t('providersOrderUnread')}</span> <SettingsReadAgain/></p></div>
 </>;
 const save=async(body:object):Promise<boolean>=>{
  setBusy(true); setError('');
  let ok=false; let code='';
  try {
   const response=await fetch('/api/provider-order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})});
   ok=response.ok; if(!ok) code=String(((await response.json().catch(()=>null)) as {error?:unknown}|null)?.error||'');
  } catch { ok=false; }
  setBusy(false);
  if(!ok) setError(orderReason(code));
  return ok;
 };
 const move=async(by:-1|1)=>{
  if(busy||gate.waiting) return;
  const next=placed.filter(found=>found.id!==entry.id); next.splice(at+by,0,entry);
  if(!await save({intent:'order',entries:next.map(found=>({provider:found.provider,account:found.account}))})) return;
  gate.saved(next.map(found=>found.id).join(' '));
  if(at+by===0) setRefocus('down'); else if(at+by===placed.length-1) setRefocus('up');
  toast(t('providersOrderSaved'));
  redraw.inPlace();
 };
 const turn=async()=>{
  if(busy) return;
  const next=!on; setTurned(next);
  if(!await save({intent:'switch',provider:entry.provider,account:entry.account,enabled:next})) { setTurned(null); return; }
  toast(t(next?'providersOnSaved':'providersOffSaved',entry.name));
  redraw.inPlace();
 };
 const place=t('providersPlace',String(at+1),String(placed.length));
 return <>
  <h6 className="pv-group" id={`${id}-h`}>{t('providersOrder')}</h6>
  <div className="panel-card" role="group" aria-labelledby={`${id}-h`}>
   <div className="panel-row pv-fact"><span className="panel-row__text"><span className="panel-row__d" id={`${id}-t`}>{t('providersPlaceLabel')}</span></span>
    <span className="pv-fact__v pv-place"><span id={id}>{place}</span>
     {owner&&<><button ref={up} type="button" className="circle-btn pv-move" aria-label={t('providersMoveUpLabel',entry.name)} title={t('providersMoveUp')} aria-describedby={id} disabled={at===0} aria-disabled={busy||gate.waiting||undefined} onClick={()=>move(-1)}><SettingsIcon name="up"/></button>
      <button ref={down} type="button" className="circle-btn pv-move" aria-label={t('providersMoveDownLabel',entry.name)} title={t('providersMoveDown')} aria-describedby={id} disabled={at===placed.length-1} aria-disabled={busy||gate.waiting||undefined} onClick={()=>move(1)}><SettingsIcon name="down"/></button></>}
    </span></div>
   <div className="panel-row pv-fact"><span className="panel-row__text"><span className="panel-row__t" id={`${id}-use`}>{t('providersUse')}</span></span>
    {owner?<button type="button" className="switch" role="switch" id={`${id}-switch`} aria-checked={on} aria-label={t('providersUseLabel',entry.name)} aria-disabled={busy} onClick={turn}/>
     :<span className="pv-fact__v" id={`${id}-state`}>{t(on?'providersOn':'providersOff')}</span>}
   </div>
  </div>
  {error&&<p className="set-err" role="alert">{t(error)}</p>}
 </>;
}

// The models this Provider offers (#620, #939): every model it lists is offered in the chat's "+" menu, on every Agent
// and for the Fallback model while the Provider is switched on; there is no switch for one model. Closed until opened
// (#2705), its count in its summary. `panel` is the account row's own id.
function ProviderModels({panel,models}:{panel:string,models:ProviderModelsData[string]|null}) {
 // The list is the provider's own when it said which models it serves the key (#643), not the Engine's catalogue.
 const {t}=useI18n();
 const id=`pv-d-${panel}-models`;
 return <details className="pv-adv" id={`${id}-open`}><summary className="link-btn pv-adv__s" id={`${id}-h`}><SettingsIcon name="forward"/><span>{models?.length?t('providersModelsCount',String(models.length)):t('providersModels')}</span></summary>
  {models===null?<div className="panel-card"><p className="panel-empty"><span>{t('providersModelsUnread')}</span> <SettingsReadAgain/></p></div>
   :!models.length?<div className="panel-card"><p className="panel-empty">{t('providersModelsNone')}</p></div>
   :<ul className="panel-card" id={id} aria-labelledby={`${id}-h`}>{models.map(({model})=>
    <li className="panel-row" key={model}><span className="panel-row__text"><span className="panel-row__t"><bdi dir="ltr">{model}</bdi></span></span></li>)}</ul>}
 </details>;
}

// What a refused name says: the route's codes (app/api/provider-names) and the field's own check.
const nameReason:Record<string,string>={providerNotAllowed:'providersNotAllowed',providerNameInvalid:'providersNameInvalid'};
// The Provider's name: what the Owner named it, or its kind's own. The Owner changes it here; an empty name gives the
// kind's own back. Every other Member reads it.
function NameFact({company,owner,entry}:{company:string,owner:boolean,entry:Entry}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [value,setValue]=useState(entry.name); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 // A name the server changed (a refresh after a save) is the field's new start.
 const [was,setWas]=useState(entry.name);
 if(was!==entry.name) { setWas(entry.name); setValue(entry.name); }
 if(!owner||!entry.account) return <Fact label={t('providersName')}><bdi>{entry.name}</bdi></Fact>;
 const id=`pv-name-${entry.id}`;
 const given=value.trim(); const unchanged=(given||entry.own)===entry.name;
 const save=async()=>{
  if(busy||unchanged) return;
  if(given.length>nameLimit) { setError('providerNameInvalid'); return; }
  setBusy(true); setError('');
  let answer:{ok:boolean,error:string};
  try {
   const response=await fetch('/api/provider-names',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,provider:entry.provider,account:entry.account,name:given===entry.own?'':given})});
   const body=await response.json().catch(()=>null) as {error?:unknown}|null;
   answer={ok:response.ok,error:response.ok?'':String(body?.error||'')};
  } catch { answer={ok:false,error:''}; }
  setBusy(false);
  if(!answer.ok) { setError(answer.error||'providersNameFailed'); return; }
  toast(t('providersNameSaved'));
  // The name saved leaves Save with nothing to do: the focus goes back to the field (#3518).
  const field=document.getElementById(id); focusBack(field,field?.closest('form'));
  redraw.inPlace();
 };
 return <form className="pv-rename" onSubmit={event=>{ event.preventDefault(); void save(); }}>
  <label className="set-label" htmlFor={id}>{t('providersName')}</label>
  <div className="pv-rename__row">
   <input className="set-input" id={id} type="text" maxLength={nameLimit} autoComplete="off" spellCheck={false} dir="auto" value={value} readOnly={busy}
    placeholder={entry.own} onChange={event=>{ setValue(event.target.value); setError(''); }}/>
   <button type="submit" className="btn btn--secondary btn--sm" disabled={!busy&&unchanged} {...whileSaving(busy)}>{t('providersNameSave')}</button>
  </div>
  {error&&<p className="set-err" role="alert">{t(nameReason[error]??'providersNameFailed')}</p>}
 </form>;
}

// `known`: the provider's accounts the list showed when a Sign in again of a named account started (#3205).
type Started={session:string,code:string,link:string,interval:number,known:string[]|null};
async function ask(body:object):Promise<{ok:boolean,lost:boolean,body:Record<string,unknown>}> {
 try {
  const response=await fetch('/api/company-sign-in',{method:'POST',headers:{'Content-Type':'application/json',...(Reflect.get(body,'intent')==='poll'?{[pollHeader]:'1'}:{})},body:JSON.stringify(body)});
  return {ok:response.ok,lost:lostAsk(response.status),body:await response.json() as Record<string,unknown>};
 } catch { return {ok:false,lost:lostAsk(),body:{error:'signInFailed'}}; }
}
// The Company's name in the command as the shell reads it back exactly, with the characters a double quote would expand.
const quoted=(value:string)=>`"${value.replace(/[\\"$`]/g,char=>`\\${char}`)}"`;

// One subscription's state and, for the Owner, its sign-in (#3, #384): ChatGPT's starts here (a code and a link) and is
// followed until it is connected; Claude's is the install's command line only. A sign-in that serves some Agents only can
// be replaced by one every Agent uses, and a connected one, or one whose sign-in ended (`dead`), signs in again (#2705,
// #4488); taking one off is Remove the account, which asks first. `row` draws it as a row of the dialog that adds an account, with its mark and only its sign-in: one
// already connected then adds another account beside it (#618). `account` is the Engine's id of the account shown, and
// `known` the ids of every account of its provider the list shows.
// Sign in again on a named ChatGPT account checks the account it signed in to (#3205): the Engine keeps an account's id
// when the same account signs in again, so an id the list did not show is another login, added beside the named one, which
// is then said to still need its sign-in, never "Signed in".
function SubscriptionActions({company,companyName,owner,provider,name,state,dead=false,row=false,account=null,known=[]}:{company:string,companyName:string,owner:boolean,provider:SubscriptionProvider,name:string,state:SubscriptionState,dead?:boolean,row?:boolean,account?:string|null,known?:string[]}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [started,setStarted]=useState<Started|null>(null);
 const [note,setNote]=useState<{key:string,alert?:boolean,args?:string[]}|null>(null);
 const [pending,startTransition]=useTransition();
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{ if(timer.current) clearTimeout(timer.current); },[]);
 // While a sign-in waits, Hermes is asked again at the interval it gave until the person finishes, it ends, or the page
 // closes. A finished one reads as a toast, since the Provider then moves out of this list into its own row.
 useEffect(()=>{
  if(!started) return;
  let stopped=false; const again=askedAgain();
  const poll=async()=>{
   const answer=await ask({company,provider,intent:'poll',session:started.session,...(started.known&&account?{account}:{})});
   if(stopped) return;
   const status=String(answer.body.status||'');
   if(again(answer.lost)||answer.ok&&status==='pending') { timer.current=setTimeout(poll,started.interval*1000); return; }
   setStarted(null);
   const listed=answer.body.accounts;
   const approved=answer.ok&&status==='approved';
   const connectedEmail=typeof answer.body.email==='string'&&answer.body.email?answer.body.email:null;
   const accountEmails=answer.body.emails&&typeof answer.body.emails==='object'&&!Array.isArray(answer.body.emails)?answer.body.emails as Record<string,unknown>:null;
   const emailOf=(id:string|null)=>id&&accountEmails&&typeof accountEmails[id]==='string'?String(accountEmails[id]):connectedEmail;
   // Checked only when the pool could be read after the approval: an unread one says the account was not checked.
   const checked=approved&&!!started.known?Array.isArray(listed)?listed.some(id=>!started.known!.includes(String(id)))?'other':'same':'unread':null;
   if(checked==='other') {
    const added=Array.isArray(listed)?String(listed.find(id=>!started.known!.includes(String(id)))):null;
    const addedEmail=emailOf(added);
    setNote(addedEmail?{key:'providersSignedInOtherAs',args:[addedEmail,name],alert:true}:{key:'providersSignedInOther',args:[name],alert:true});
   }
   else if(checked==='unread') setNote({key:'providersSignedInUnchecked',args:[name]});
   else if(approved) {
    const connected=emailOf(account);
    if(connected) toast(t('signInDoneAs',connected));
    else toast(t('signInDone'));
   }
   else setNote({key:answer.ok?'signInEnded':String(answer.body.error||'signInFailed'),alert:true});
   redraw.inPlace();
  };
  timer.current=setTimeout(poll,started.interval*1000);
  return ()=>{ stopped=true; if(timer.current) clearTimeout(timer.current); };
 },[started,company,provider,account,name,redraw,t]);
 // Sign in and Cancel give their place to each other: the focus follows to the link to open, or back (#3518).
 const linkRef=useRef<HTMLAnchorElement>(null); const startRef=useRef<HTMLButtonElement>(null); const focusNext=useFocusNext();
 const act=(intent:'start'|'cancel')=>{ if(!pending) startTransition(async()=>{
  setNote(null);
  const answer=await ask({company,provider,intent,...(intent==='cancel'&&started?{session:started.session}:{})});
  if(intent==='start') {
   if(answer.ok) focusNext(()=>linkRef.current);
   if(answer.ok) setStarted({session:String(answer.body.session),code:String(answer.body.code),link:String(answer.body.link),interval:Number(answer.body.interval)||5,known:again&&account?known:null});
   else setNote({key:String(answer.body.error||'signInFailed'),alert:true});
   return;
  }
  focusNext(()=>startRef.current);
  setStarted(null);
 }); };
 const another=row&&state==='connected';
 // A connected account signs in again (#2705): ChatGPT's starts here as a new sign-in does, and the Engine keeps the
 // account's id when the same account signs in (#618); Claude's is the install's command line, shown when asked for.
 const again=!row&&owner&&(state==='connected'||dead);
 const [command_,setCommand]=useState(false);
 const connect=owner&&(row||state==='notConnected'||partial(state)||again);
 const command=`gtmworks sign-in claude --company ${quoted(companyName)}`;
 const startLabel=again?t('providersSignInAgainLabel',name):t(another?'providersConnectAnotherLabel':'signInConnectLabel',name);
 // A connected account is under "Connected accounts" (#4465): its Status is drawn only when it is anything else.
 const status=row||dead||state!=='connected';
 return <>
  {(status||connect&&!started)&&<div className="panel-row">{row&&<AppTile app={tileOf({kind:'subscription',provider,name})} label={name}/>}
   {status&&<span className="panel-row__text"><span className={row?'panel-row__t':'panel-row__d'}>{row?<bdi>{name}</bdi>:t('providersStatus')}</span>
    <span className={row?'panel-row__d':'panel-row__t'} id={`${row?'add-':''}sub-${account?`${provider}-${account}`:provider}-state`}>{t(dead?'providersSignedOut':stateText[state])}</span></span>}
   {connect&&provider==='openai-codex'&&!started&&<button type="button" className={`btn ${again?'btn--secondary':'btn--primary'} btn--sm`} ref={startRef} {...whileSaving(pending)} aria-label={startLabel} onClick={()=>act('start')}>{t(again?'providersSignInAgain':another?'providersConnectAnother':'signInConnect')}</button>}
   {again&&provider==='anthropic'&&<button type="button" className="btn btn--secondary btn--sm" aria-expanded={command_} aria-label={startLabel} onClick={()=>setCommand(!command_)}>{t('providersSignInAgain')}</button>}
  </div>}
  {owner&&started&&<div className="sub-step" role="group" aria-label={startLabel}>
   <p><a className="link-btn" ref={linkRef} href={started.link} target="_blank" rel="noopener noreferrer">{t('signInOpenLink')}</a> {t('signInEnterCode')}</p>
   <code className="sub-code" dir="ltr" translate="no">{started.code}</code>
   <p className="set-hint" role="status">{t('signInWaiting')}</p>
   <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={()=>act('cancel')}>{t('cancel')}</button></div>
  </div>}
  {connect&&provider==='anthropic'&&(!again||command_)&&<div className="sub-step">
   <p>{t('signInTerminalOnly')}</p><code className="sub-code sub-code--cmd" dir="ltr" translate="no">{command}</code><p className="set-hint">{t('signInTerminalWho')}</p></div>}
  {note&&<p className={note.alert?'set-err':'set-hint'} role={note.alert?'alert':'status'}>{t(note.key,...(note.args??[]))}</p>}
 </>;
}

type Answer={ok:boolean,error:string};
async function send(body:object):Promise<Answer> {
 try {
  const response=await fetch('/api/provider-keys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const answer=await response.json().catch(()=>null) as {error?:unknown}|null;
  return {ok:response.ok,error:response.ok?'':String(answer?.error||'')};
 } catch { return {ok:false,error:''}; }
}
const keyReason=(code:string)=>code==='keyNotAllowed'?'settingsModelsKeyRefused':'settingsModelsKeyError';

// One provider's key (#124): whether it is set and, for the Owner, the one field that gives it or changes it; Remove the
// account takes it away, after asking (#2705). The value is never drawn back: the field starts empty every time and is
// cleared after it is sent. `rowed` draws it as a row of the dialog that adds an account, with the provider's mark, its
// field open at once (`startOpen`). `out`: the Engine's pool found the key out of usage (#2702), so its status says that,
// not only that it is set.
function KeyActions({company,owner,row,rowed=false,out=false,startOpen=false}:{company:string,owner:boolean,row:KeyRow,rowed?:boolean,out?:boolean,startOpen?:boolean}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [open,setOpen]=useState(startOpen); const [value,setValue]=useState(''); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const act=async()=>{
  if(busy) return;
  if(value.trim().length<8) { setError('settingInvalid'); return; }
  // The typed value leaves the field as it is sent, whatever the answer.
  const sent=value.trim(); setValue('');
  setBusy(true); setError('');
  const answer=await send({company,provider:row.provider,intent:'set',value:sent});
  setBusy(false);
  if(!answer.ok) { setError(answer.error||'keyFailed'); return; }
  setOpen(false);
  focusBack(document.getElementById(`${id}-open`),document.getElementById(`${id}-form`));
  toast(t('settingsModelsKeySaved'));
  redraw.inPlace();
 };
 const id=`mdl-key-${row.provider}`;
 return <>
  {(rowed||!row.set||out||owner)&&<div className="panel-row">{rowed&&<AppTile app={tileOf({kind:'key',provider:row.provider,name:row.label})} label={row.label}/>}
   {(rowed||!row.set||out)&&<span className="panel-row__text"><span className={rowed?'panel-row__t':'panel-row__d'}>{rowed?<bdi>{row.label}</bdi>:t('providersStatus')}</span>
    <span className={rowed?'panel-row__d':'panel-row__t'} id={`${id}-state`}>{t(row.set?out?'providersKeyOut':'settingsModelsKeySet':'settingsModelsKeyUnset')}</span></span>}
   {owner&&<button type="button" id={`${id}-open`} className={row.set?'btn btn--secondary btn--sm':'link-btn'} aria-expanded={open} aria-controls={`${id}-form`} aria-label={row.set?t('providersChangeKeyLabel',row.label):undefined}
    onClick={()=>{ setOpen(!open); setValue(''); setError(''); }}>{t(row.set?'providersChangeKey':'settingsModelsKeyGive')}</button>}
  </div>}
  {owner&&open&&<div className="sub-step" id={`${id}-form`}>
   <label className="set-label" htmlFor={`${id}-value`}>{t('settingsModelsKeyValue')}</label>
   <input className="set-input" id={`${id}-value`} type="password" dir="ltr" autoComplete="new-password" spellCheck={false} value={value} readOnly={busy} autoFocus={startOpen}
    onChange={event=>setValue(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter') act(); }}/>
   <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--primary btn--sm" {...whileSaving(busy)} onClick={act}>{t('settingsModelsKeySave')}</button></div>
  </div>}
  {error&&<p className="set-err" role="alert">{t(keyReason(error))}</p>}
 </>;
}
