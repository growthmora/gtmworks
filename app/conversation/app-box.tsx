'use client';
import { createContext, useContext, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AppTile } from '@/components/app-tile';
import { ShellIcon } from '@/components/shell-icon';
import { appByKey } from '@/lib/app-catalogue.mjs';
import { named } from '@/lib/bidi';
import type { RunStep, RunStepApp } from '@/lib/conversations';
import { signInToApp, type SignInOutcome } from '@/app/app-sign-in';
import { useAppsReader, useAppsSheet } from '@/app/apps-sheet-open';
import { appsChanged, onForAnother, retestApp, useCompanyApps } from '@/app/company-apps-read';
import en from '@/lib/messages/app-box.en.json';

// The box an Agent puts in its reply when what was asked needs an App it does not have (#4561, ADR 0083): Hermes's own
// connection card, drawn while the Turn waits on it (asking-card.tsx) and, once the Turn went on, from the session's own step
// (turn.tsx), so gtmworks keeps nothing for it. An Administrator presses it and signs in in the vendor's window, or types the
// App's key in the box: /api/company-apps, the Apps screen's own route, checks them and writes it to the Agent's profile, and
// nothing typed here is ever a message. While the Turn waits, gtmworks's plugin sees the App and the same Turn carries on
// (gtmworks-plugin/app_box.py); a box pressed later sends one short message, so the Agent carries on then too.
//
// `RequestBox` is what any request for a person's press is drawn with: what is asked for, who may press it, its waiting, done
// and refused states. `AppBox` is what an App adds to it, and skill-box.tsx what a Skill does (#4563).

const say=(key:string,...values:unknown[])=>(en as Record<string,string>)[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));

/** The chat's own send, for the message that tells the Agent to carry on; null where the reader writes nothing. */
export const ChatSay=createContext<((text:string)=>void)|null>(null);

// Who may press a box in this Company, read when the first box that waits is shown and kept for the page's life.
export type Pressers={may:boolean,who:string[]};
const pressers=new Map<string,Promise<Pressers|null>>();
export function usePressers(company:string,person:string) {
 const [read,setRead]=useState<Pressers|null>(null);
 useEffect(()=>{
  let gone=false,again:ReturnType<typeof setTimeout>|undefined; const key=`${company}:${person}`;
  const ask=()=>{
   const reading=pressers.get(key)??fetch(`/api/company-apps?${new URLSearchParams({company,who:'1'})}`,{cache:'no-store'}).then(answer=>answer.ok?answer.json() as Promise<Pressers>:null).catch(()=>null);
   pressers.set(key,reading);
   // One that failed is asked again while the box is on the page: without it nobody could press.
   void reading.then(answer=>{ if(!answer&&pressers.get(key)===reading) pressers.delete(key); if(gone) return; if(answer) setRead(answer); else again=setTimeout(ask,4000); });
  };
  ask();
  return ()=>{ gone=true; clearTimeout(again); };
 },[company,person]);
 return read;
}

/** `words`: what the one kind of request says of itself, done and of who may press it. `facts`: what every reader is told of it
 * before the press. `closed`: nothing is left to press, and why. */
export function RequestBox({tile,title,use,done,closed,facts,words,pressers:read=null,children,left,error,named:kind}:{tile:ReactNode,title:ReactNode,use?:ReactNode,done:boolean,closed?:string,facts?:ReactNode,words:{done:string,who:(names:string)=>ReactNode},pressers?:Pressers|null,children?:ReactNode,left?:{label:string,run:()=>void,busy:boolean},error?:ReactNode,named:string}) {
 const id=useId(); const sub=closed??use;
 return <section className="reply-card app-box card-in" aria-labelledby={id} data-box={kind} data-state={done?'done':closed?'closed':'waiting'}>
  <div className="app-box__head">{tile}<div className="card__titles"><h4 className="card__title" id={id}>{title}</h4>{!done&&sub&&<p className="card__sub">{sub}</p>}</div>
   {done&&<span className="app-box__done" role="status"><ShellIcon name="check"/>{words.done}</span>}</div>
  {!done&&!closed&&facts}
  {!done&&!closed&&read&&<>
   {read.may?children:<p className="app-box__line">{words.who(new Intl.ListFormat('en',{type:'disjunction'}).format(read.who))}</p>}
   {error&&<p className="app-box__error" role="alert">{error}</p>}
  </>}
  {!done&&!closed&&left&&!read?.may&&<div className="card__actions"><button type="button" className="btn btn--secondary" aria-disabled={left.busy} onClick={left.run}>{left.label}</button></div>}
 </section>;
}

// A sign-in belongs to the page, not to the box that started it: a Turn that ends while its person is in the vendor's window
// draws its box again from the session, and that one goes on showing the same sign-in and its end.
export type Press={at:'connecting'|'connected'|'failed',error?:string,why?:string,stop?:()=>void,told?:boolean,read?:boolean};
export const presses=new Map<string,Press>(); const watching=new Set<()=>void>();
export const setPress=(key:string,press:Press|null)=>{ if(press) presses.set(key,press); else presses.delete(key); for(const one of watching) one(); };
// One that connected is let go once its Agent knows and the list of Apps says so itself: an App taken off later is asked for anew.
export const letGo=(key:string,part:'told'|'read')=>{ const now=presses.get(key); if(now?.at!=='connected') return; const next={...now,[part]:true}; if(next.told&&next.read) setPress(key,null); else presses.set(key,next); };
export const usePress=(key:string)=>useSyncExternalStore(changed=>{ watching.add(changed); return ()=>{ watching.delete(changed); }; },()=>presses.get(key),()=>undefined);

/** One App for one Agent. `waits`: the Turn waits on this box, so its Agent carries on by itself once the App is there.
 * `live`: the Turn that asked is still running. `leave`: "Not now". */
type Box={company:string,agent:{id:string,name:string},app:string,live?:boolean,waits?:boolean,writer:boolean,leave?:()=>Promise<string|null>};
export function AppBox({connected=false,...box}:Box&{connected?:boolean}) {
 // An App that was connected in the reply is said so from the session, with nothing read.
 return connected?<Frame app={box.app} agent={box.agent.name} done/>:<AppPress {...box}/>;
}
function Frame({app,agent,...box}:{app:string,agent:string,mark?:string,name?:string}&Omit<Parameters<typeof RequestBox>[0],'tile'|'title'|'named'|'words'>) {
 const entry=appByKey(app); const name=box.name??entry?.name??app;
 return <RequestBox {...box} named={app} words={{done:say('connected'),who:names=>named(say,'who',names)}} tile={<AppTile app={{key:app,mark:box.mark??entry?.mark??name.slice(0,1).toUpperCase()}} size="lg"/>} title={named(say,'for',name,agent)}/>;
}
function AppPress({company,agent,app,live=false,waits=false,writer,leave}:Box) {
 const {t}=useI18n(); const reader=useAppsReader(company); const {person}=reader; const openSheet=useAppsSheet(); const chatSay=useContext(ChatSay);
 const key=`${company}:${agent.id}:${app}`; const press=usePress(key);
 const items=useCompanyApps(reader,{tests:false});
 const item=items?.find(one=>one.key===app); const name=item?.name??appByKey(app)?.name??app;
 const state=item?.agents.find(one=>one.id===agent.id)?.state;
 // While the Turn waits, the App does not answer for this Agent, whatever its last read said. Later, one the Agent has now is
 // asked once whether it works, so the box never says connected of one that does not.
 const [here,setHere]=useState(false);
 const done=press?.at==='connected'||(waits?here:state==='connected'); const unsure=!waits&&!done&&state==='checking';
 useEffect(()=>{ if(unsure) retestApp({company,person},app); },[unsure,company,person,app]);
 const pressable=usePressers(company,person); const read=unsure?null:pressable;
 const [token,setToken]=useState(''); const [values,setValues]=useState<Record<string,string>>({}); const [missing,setMissing]=useState(false);
 const [leaving,setLeaving]=useState(false); const [refused,setRefused]=useState('');
 const field=useId();
 // A press that connected after its Turn went on tells the Agent once, from whichever box shows it then.
 const tell=press?.at==='connected'&&!press.told&&!live&&writer;
 useEffect(()=>{
  const now=presses.get(key);
  if(!tell||!now||now.told||!chatSay) return;
  letGo(key,'told'); chatSay(say('carryOn',name));
 },[tell,key,name,chatSay]);
 useEffect(()=>{ if(waits&&press?.at==='connected'&&!press.told) letGo(key,'told'); },[waits,key,press]);

 const keyNames=item?.auth==='command'?item.agents.find(one=>one.id===agent.id)?.keys??item.keys??[]:[];
 const fields=[...(item?.auth==='header'?[{name:'',label:say('token'),secret:true,required:true}]:[]),
  ...(item?.fields??[]).map(one=>({name:one.name,label:one.prompt||one.name,secret:/(SECRET|KEY|TOKEN)$/.test(one.name),required:one.required})),
  ...keyNames.map(one=>({name:one,label:one,secret:true,required:true}))];
 const valueOf=(one:string)=>one?values[one]??'':token;
 const connect=async()=>{
  if(press?.at==='connecting') return;
  // An App that starts by a command has more to fill in than a key: its own form opens over the chat.
  if(item?.source==='own') { openSheet?.(null,app,agent.id); return; }
  if(fields.some(one=>one.required&&!valueOf(one.name).trim())) { setMissing(true); return; }
  setMissing(false); setRefused('');
  const ended=new AbortController();
  setPress(key,{at:'connecting',stop:()=>ended.abort()});
  const result:SignInOutcome=await signInToApp({company,agent:agent.id,app,shared:onForAnother(items,app,agent.id),auth:item?.auth,clientReady:!!item&&!item.clientNeeded,signal:ended.signal,openApp:one=>openSheet?.(null,one,agent.id),
   typed:{...(item?.auth==='header'?{token}:{}),...(item?.fields?.length?{fields:values}:{}),...(keyNames.length?{keys:keyNames.map(one=>({name:one,value:values[one]??''}))}:{})}});
  if('state' in result&&result.state==='connected') { setToken(''); setValues({}); setHere(true); setPress(key,{at:'connected'}); void Promise.resolve(appsChanged(reader)).finally(()=>letGo(key,'read')); return; }
  setPress(key,ended.signal.aborted||!('error' in result)?null:{at:'failed',error:result.error,...(result.why?{why:result.why}:{})});
 };
 const connecting=press?.at==='connecting';
 const later=leave?async()=>{ if(leaving) return; setLeaving(true); setRefused(''); const failure=await leave(); if(failure) { setLeaving(false); setRefused(failure); } }:undefined;
 const tokenPage=appByKey(app)?.tokenPage;
 return <Frame app={app} agent={agent.name} name={item?.name} mark={item?.mark} done={done} pressers={read} use={item?.use}
  left={later&&writer?{label:say('later'),run:()=>void later(),busy:leaving}:undefined}
  error={missing?say('needed'):refused?t(refused):press?.at==='failed'?<>{t(press.error??'connectFailed')}{press.why&&<> <bdi dir="auto">{press.why}</bdi></>}</>:undefined}>
  {item?.clientNeeded?<><p className="app-box__line">{named(say,'setup',name)} <a className="link-btn" href={item.clientNeeded.guide} target="_blank" rel="noopener noreferrer">{say('guide')}</a></p>
   {later&&writer&&<div className="card__actions"><button type="button" className="btn btn--secondary" aria-disabled={leaving} onClick={()=>void later()}>{say('later')}</button></div>}</>
  :<form className="app-box__form" onSubmit={event=>{ event.preventDefault(); void connect(); }}>
   {fields.map((one,at)=><label key={one.name||'token'} className="app-box__field"><span>{one.label}</span>
    <input className="set-input" type={one.secret?'password':'text'} autoComplete="off" dir="ltr" aria-describedby={at===fields.length-1?`${field}-hint`:undefined} aria-invalid={missing&&one.required&&!valueOf(one.name).trim()||undefined}
     value={valueOf(one.name)} onChange={event=>{ const next=event.target.value; setMissing(false); if(one.name) setValues(now=>({...now,[one.name]:next})); else setToken(next); }}/></label>)}
   {fields.length>0&&<p className="app-box__hint" id={`${field}-hint`}>{named(say,'private',agent.name)}{item?.auth==='header'&&tokenPage&&<> <a className="link-btn" href={tokenPage} target="_blank" rel="noopener noreferrer">{say('tokenPage')}</a></>}</p>}
   <div className="card__actions">
    <button type="submit" className="btn btn--primary" aria-label={connecting?undefined:say('connectLabel',name,agent.name)} aria-disabled={connecting||items===undefined}>{say(connecting?'connecting':'connect')}</button>
    {connecting?<button type="button" className="btn btn--secondary" onClick={()=>press?.stop?.()}>{say('stop')}</button>
     :later&&writer&&<button type="button" className="btn btn--secondary" aria-disabled={leaving} onClick={()=>void later()}>{say('later')}</button>}
   </div>
  </form>}
 </Frame>;
}

/** The boxes a reply left (its steps' `apps`): one for each App, connected if any of its calls ended so. */
export function AppBoxes({steps,company,agent,writer}:{steps:RunStep[]|undefined,company:string,agent:{id:string,name:string},writer:boolean}) {
 const asked=new Map<string,RunStepApp>();
 for(const step of steps??[]) for(const one of step.apps??[]) if(!asked.get(one.app)?.connected) asked.set(one.app,one);
 return [...asked.values()].map(one=><AppBox key={one.app} company={company} agent={agent} app={one.app} connected={one.connected} writer={writer}/>);
}
