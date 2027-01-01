'use client';
import { readOrder } from '@/lib/read-order';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useTransition, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { AppTile } from '@/components/app-tile';
import { ShellIcon } from '@/components/shell-icon';
import { searchFold, startsWords } from '@/lib/arabic-search.mjs';
import { skillsReaching, type ReachAgent } from '@/lib/skills-reaching.mjs';
import { partUrl, useSettingsPart, foundRead, firstReading } from './settings-part-read';
import { ReadRegion } from './settled';
import { AgentFace } from '@/components/agent-face';
import { SettingsIcon } from './settings-icons';
import { InfoTip } from './settings-info';
import { toast } from './toast';
import { AgentsOlder, agentsOlder } from './agents-older';
import { askedAgain, cancelLeft, lostAsk } from './sign-in-followed';
import { AppSignInPaste, type PasteResult } from './app-sign-in-paste';
import { appsChanged, readApps, retestApp } from './company-apps-read';
import { useAppsReader } from './apps-sheet-open';
import { useSettingsRedraw } from './settings-redraw';
import { pollHeader } from '@/lib/person-use.mjs';
import { appsGroups, appKey, serverKeyOf } from '@/lib/app-catalogue.mjs';
import { useSaidWhen } from './agent-made';
import { useSettingsList } from './settings-list-bar';
import { byText } from '@/lib/settings-list.mjs';
import type { AppAgent, AppCategory, CompanyApp } from '@/lib/app-catalogue.mjs';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// Settings, Apps (#30; design-reference: appsHeadHTML, appsListHTML, appCardHTML, appDetailHTML, the app-agent and
// app-pick cases). The server reads each Agent's state of each app from the Engine (lib/company-app-items.ts); here the
// list is searched and filtered, and the Owner turns an app on or off for each Agent, follows its sign-in and
// disconnects it through /api/company-apps, which checks the Owner again. The same list and page are drawn in
// Settings, one address per view, and in the Connect apps sheet (app/apps-sheet.tsx, #201), where they change in place.
export type AppItem=CompanyApp&{use:string,can:string,words:string};
export type AppsPlace={kind:'address',slug:string}|{kind:'sheet',slug?:string,open:(key:string)=>void,back:(from:string)=>void,close:()=>void};
type Text=Record<string,string>;
const sayer=(text:Text)=>(key:string,...values:string[])=>values.reduce((line,value,index)=>line.replaceAll(`{${index}}`,()=>value),text[key]??'');
const order:AppCategory[]=['ads','content','communication','analytics','sales','more'];
// A line naming the app or an Agent keeps each name in its own direction.
const named=(line:string,...names:string[])=>line.split(/(\{\d\})/).map((part,index)=>{ const at=/^\{(\d)\}$/.exec(part); return at?<bdi key={index}>{names[Number(at[1])]}</bdi>:part; });
type Say=(key:string,...values:string[])=>string;
// An Agent whose app is on but cannot reach it for want of a sign-in: one never made (#1362) or one that stopped working.
const needsSignIn=(state:AppAgent['state'])=>state==='waiting'||state==='attention';
// An App that did not answer for a cause that is not its sign-in: one that has none (a command, an open server), or whose own
// words say that its server was down. A sign-in that ended is told by the Engine with no words a person could use (reasonOf,
// lib/engine/apps.mjs), so what is left unsaid stays the sign-in's. A server that answered 401 or 403 did answer: it refused
// the token, though the Engine calls that a failed transport too.
const refusedToken=/\bHTTP 40[13]\b/i;
const serverDown=/\b5\d\d\b|timed? ?out|transports failed|connection attempts|connection (?:refused|reset|closed|error)|could ?n.t connect|name or service/i;
const notTheSignIn=(auth:CompanyApp['auth'],reasons:Iterable<string>)=>auth==='none'||auth==='command'||[...reasons].some(reason=>serverDown.test(reason)&&!refusedToken.test(reason));
// Faces stand for the Agents named on the App's page, so they are left to the eye (design-reference: faceStack, face): the
// first few, and how many more, so a Company of many Agents never runs them under the card's button (#4458).
const facesShown=5;
const faces=(agents:AppAgent[])=><span className="fstack" aria-hidden="true">{agents.slice(0,facesShown).map(agent=><AgentFace key={agent.id} agent={agent.id} size={18}/>)}{agents.length>facesShown&&<span className="num muted">+{agents.length-facesShown}</span>}</span>;
const face=(agent:AppAgent)=><span aria-hidden="true"><AgentFace agent={agent.id} size={28}/></span>;

// One step between the list and an app's page: a link in Settings, a button in the sheet, with the same id, class and
// label. `stay` keeps the person on the app's page while a sign-in is followed or a request is on its way: the control
// is marked unavailable, and in Settings it has no address, so no click of any kind leaves.
type Step={open:string}|{back:string};
function To({place,step,stay=false,...props}:{place:AppsPlace,step:Step,stay?:boolean,className:string,id:string,'aria-label'?:string,children:ReactNode}) {
 if(place.kind==='address') return stay?<a {...props} role="link" tabIndex={0} aria-disabled="true"/>
  :<Link {...props} href={settingsHref(place.slug,'apps','open' in step?{app:step.open}:{})} replace={'back' in step||undefined}/>;
 return <button type="button" {...props} aria-disabled={stay||undefined} onClick={()=>{ if(stay) return; if('open' in step) place.open(step.open); else place.back(step.back); }}/>;
}
function Close({place}:{place:AppsPlace}) {
 const {t}=useI18n();
 return place.kind==='sheet'?<button type="button" className="circle-btn" id="apps-close" aria-label={t('sheetClose')} onClick={place.close}><ShellIcon name="x"/></button>:null;
}
// The sheet's title names the dialog; Settings' is the Settings page's page heading.
const titled=(place:AppsPlace)=>place.kind==='sheet'?{className:'sheet__title',id:'apps-title'}:{className:'sheet__title sov-h',id:'sov-h'};

// A card says only what its group's heading does not (#4458): under "Connected" the Agents that use it, under "Available to
// connect" nothing. `alone`: no heading tells the state (the list by name), so an app that is on says it.
function State({app,alone,say}:{app:CompanyApp,alone:boolean,say:Say}) {
 // An app that is on reads "checking…" until its own test answers (#898): the list never waits for it.
 if(app.state==='checking') return <span className="app__state app__state--off" role="status">{say('stateChecking')}</span>;
 if(app.state==='connected') return <span className="app__state">{alone&&<><SettingsIcon name="check"/><span>{say('stateConnected')}</span></>}{faces(app.agents.filter(agent=>agent.state==='connected'))}</span>;
 // A test the Engine never answered says nothing about the app, and asks for no new sign-in (#1025).
 if(app.state==='unchecked') return <span className="app__state app__state--off">{say('stateUnchecked')}</span>;
 // On for an Agent and never signed in to (#1362): nothing broke, it waits for its first sign-in.
 if(app.state==='waiting') return <span className="app__state app__state--off">{say('stateWaiting')}</span>;
 return app.state==='attention'?<span className="app__state app__state--warn">{say('stateAttention')}</span>:null;
}
const stateWord:Partial<Record<CompanyApp['state'],string>>={waiting:'stateWaiting',attention:'stateAttention',unchecked:'stateUnchecked'};
// A server the Administrator added says nothing of its own on its card: "A server you added" would be on every one of them.
const added=(item:AppItem)=>item.source==='custom'&&!item.docs;

// `items` are the apps the Engine offers: null when it cannot be read, undefined while the sheet is still reading them.
// `busy`: the apps are still being read, or an app's test still waited for (#2752): the list's `aria-busy`, settled once the last answer is drawn.
export function AppsList({place,company,owner,items:read,busy=false,text}:{place:AppsPlace,company:string,owner:boolean,items:AppItem[]|null|undefined,busy?:boolean,text:Text}) {
 const reader=useAppsReader(company);
 const say=sayer(text); const items=read??[];
 const [category,setCategory]=useState<AppCategory|'all'>('all');
 const ownCard=items.find(item=>item.key==='own');
 // The search, sort and filter of Settings' long lists (#3427, app/settings-list-bar.tsx), in Settings and in the Connect
 // apps sheet alike: an app is found by its words (its name, its category and what it is for), as before (#3236); the
 // list is connected first, in its groups, or by name in one; and filtered to the apps connected or not. An app still
 // being checked counts as connected, as its group does. The category chips narrow what the bar is given.
 const working=(item:AppItem)=>item.state==='connected'||item.state==='checking';
 const {shown,bar,query,sort,clear}=useSettingsList(items.filter(item=>category==='all'||item.category===category),{id:'apps',label:say('search'),
  text:item=>item.words,
  sorts:[{key:'connected',label:say('sortConnected'),compare:null},{key:'name',label:say('sortName'),compare:byText(item=>item.name)}],
  filters:[{key:'connected',label:say('filterConnected'),keep:working},{key:'not',label:say('filterNotConnected'),keep:item=>!working(item)}]});
 const needle=searchFold(query);
 // "Connected" holds the apps that work and those still being checked; an app that waits for its sign-in or needs
 // attention sits under "Waiting for you" (#2513, #3042).
 const groups=appsGroups(shown);
 // A test that answers moves its App's card to another group, which draws the card anew: the keyboard stays on the card's
 // button unless the person has moved on (#2513). `focused` is the button that held it; a click elsewhere or a Tab to
 // another control forgets it.
 const focused=useRef<string|null>(null);
 useLayoutEffect(()=>{ const id=focused.current; if(id&&document.activeElement===document.body) document.getElementById(id)?.focus(); });
 // By name every app is in one list, under one heading: when every app there is connected the heading says it, else each
 // card that is says so.
 const mixed=sort==='name'&&shown.some(working)&&!shown.every(working);
 const card=(item:AppItem,told:boolean)=>{
  // An unchecked app is tried again (its page does it), never asked for a new sign-in: the Engine never judged it (#1025).
  // An app nobody signed in to is managed like the others, a server the Owner added included: its card says it waits
  // (State) and opens its page, which holds "Sign in" and "Who uses it"; the card starts no sign-in (#2516, undoing #1362).
  const action=item.state==='unchecked'?'retry':item.state==='waiting'||item.state==='connected'||item.state==='checking'||item.source==='custom'?'manage':item.state==='attention'?'reconnect':'connect';
  return <article key={item.key} className="app-card" aria-labelledby={`app-t-${item.key}`}>
   <div className="app__top"><AppTile app={item} size="lg"/><h5 className="app__name" id={`app-t-${item.key}`}><bdi>{item.name}</bdi></h5></div>
   {!added(item)&&<p className="app__use">{item.use}</p>}
   {/* What the App reaches stays on its card. An Administrator reads the whole warning on the App's page, before connecting
       it; a reader with no button to that page reads it here. */}
   {item.care&&<p className="app__use">{say(`${item.care==='money'?'careMoney':'careCustomers'}${owner?'Short':''}`)}</p>}
   <div className="app__foot">{!told&&<State app={item} alone={mixed} say={say}/>}
    {owner&&<To place={place} step={{open:item.key}} className="btn btn--secondary btn--sm" id={`app-btn-${item.key}`} aria-label={say(`${action}Label`,item.name)}>{say(action)}</To>}</div>
  </article>;
 };
 // Apps that all wait for the same thing say it once, in their heading.
 const sameWait=(list:AppItem[])=>list.length>1&&list.every(item=>item.state===list[0].state)?stateWord[list[0].state]:undefined;
 const same=sameWait(groups.waiting), sameShown=sameWait(shown), allOn=shown.every(working);
 // "Connected" gives no number while one of its apps is still checked (#2513).
 const settled=(list:AppItem[])=>!list.some(item=>item.state==='checking');
 const group=(title:string,list:AppItem[],id:string,{counted=true,told=false}={})=>list.length>0&&<section className="apps-sec" aria-labelledby={id}><h4 className="apps-sec__h" id={id}>{title}{counted&&<> <span className="num muted">{list.length}</span></>}</h4><div className="apps-grid">{list.map(item=>card(item,told))}</div></section>;
 return <>
  <header className="apps-head" onPointerDown={()=>{ focused.current=null; }}>
   <div className="sheet__top"><h3 {...titled(place)} tabIndex={-1}>{say(place.kind==='sheet'?'title':'titleSettings')}</h3>{owner&&place.kind!=='sheet'&&<InfoTip about={say('titleSettings')} id="apps-sub">{say('subOwner')}</InfoTip>}<Close place={place}/></div>
   {/* `apps-wait` keeps the place of what comes with the apps (an Administrator's own tool, the kinds) while
       they are read, so the list under it does not drop. In Settings an Administrator's line is the title's optional help (#614); the Connect apps sheet keeps it
       under its title. Who may connect is no help but a limit, so a reader who may not sees it in both (#4458). */}
   {(!owner||place.kind==='sheet')&&<p className="apps-sub">{say(owner?'subOwner':'subOther')}</p>}
   {/* "Add your own tool" beside the search (#2706), as Hermes Desktop keeps "Add MCP server" in its toolbar: the form is
       one press away for an Administrator, however long the list. Its card stays at the list's end and in an empty search. */}
   <div className="apps-find">{bar}
    {owner&&ownCard&&<To place={place} step={{open:ownCard.key}} className="btn btn--secondary btn--sm apps-own-btn" id="apps-own">{say('reachOwnDo')}</To>}
    {owner&&read===undefined&&<span className="btn btn--secondary btn--sm apps-own-btn apps-wait" aria-hidden="true">{say('reachOwnDo')}</span>}</div>
   {read===undefined&&<div className="apps-wait" aria-hidden="true"><span className="chip">{'\u00a0'}</span></div>}
   {read!==undefined&&<div className="tpl-cats" role="group" aria-label={say('categories')}>{(['all',...order.filter(kind=>items.some(item=>item.category===kind))] as const).map(kind=>
    <button key={kind} type="button" className="chip" id={`apps-cat-${kind}`} aria-pressed={category===kind} onClick={()=>setCategory(kind)}>{say(`category.${kind}`)}</button>)}</div>}
  </header>
  <ReadRegion className="apps-body" id="apps-body" aria-live="polite" busy={busy} onPointerDown={()=>{ focused.current=null; }}
   onFocus={event=>{ focused.current=event.target instanceof HTMLElement&&event.target.id.startsWith('app-btn-')?event.target.id:null; }}
   onBlur={event=>{ if(event.relatedTarget) focused.current=null; }}>{read===undefined?<div className="panel-card"><p className="panel-empty" role="status">{say('reading')}</p></div>
   :read===null?<div className="panel-card"><p className="panel-empty"><span>{say('unreadable')}</span> <TryAgain asking={busy} again={()=>void readApps(reader,{now:true})}/></p></div>
   :!read.length?<div className="panel-card"><p className="panel-empty">{say('noneOffered')}</p></div>
   :shown.length?sort==='name'?group(say(sameShown??(allOn?'groupOn':'category.all')),shown,'apps-h-all',{counted:!allOn||settled(shown),told:!!sameShown})
    :<>{group(say('groupOn'),groups.connected,'apps-h-on',{counted:settled(groups.connected)})}{group(say(same??'groupWait'),groups.waiting,'apps-h-wait',{told:!!same})}{group(say('groupOff'),groups.off,'apps-h-off')}</>
   :<div className="tpl-empty"><b>{needle?say('noMatch',query.trim()):say('noneHere')}</b>
    {needle&&!items.some(item=>startsWords(item.words,needle))&&<Reaching place={place} company={company} owner={owner} items={items} query={query.trim()} say={say}/>}
    {(needle||shown.length<items.length)&&<div className="tpl-empty__acts"><button type="button" className="btn btn--secondary btn--sm" onClick={clear}>{say(needle?'clear':'clearFilter')}</button></div>}</div>}</ReadRegion>
 </>;
}

// What else reaches a service no App is for (#2515): the Skills the reader's Agents have on whose name or description holds
// what was typed, each with the Agents that have it, then the way to add "Your own tool (MCP)" (an Administrator's to add), which every empty search
// offers; with no Skill either, a line says nothing reaches it. The Skills are read from the Engine by the same part as
// Settings' Agents (GET /api/settings-parts, appSkills) only once a search comes up empty, and are kept nowhere here.
type AppSkills={state:string,agents:ReachAgent[]|null}|null;
function Reaching({place,company,owner,items,query,say}:{place:AppsPlace,company:string,owner:boolean,items:AppItem[],query:string,say:Say}) {
 const read=useSettingsPart<AppSkills>(partUrl(company,'appSkills'),0,foundRead as (data:AppSkills)=>boolean);
 const agents=read.data?.agents??null;
 const skills=agents?skillsReaching(agents,query):[];
 // A read that failed after a good one still holds the old list, which is not what the Agents have now.
 const unread=!agents||read.state==='failed'||agents.some(agent=>agent.skills===null);
 const own=items.find(item=>item.key==='own');
 const slug=place.slug;
 const leave=place.kind==='sheet'?place.close:undefined;
 // A Skill is listed on its Agent's page, in its Skills group.
 // The Company's shared Skills are on the Skills page, not on any one Agent's.
 const skillHref=(skill:{shared:boolean,agents:{id:string}[]})=>skill.shared?`/c/${slug}/skills`:`${agentPageHref(slug!,skill.agents[0].id,'learning')}#set-h-skills`;
 const agentHref=(skill:{shared:boolean},agent:string)=>skill.shared?undefined:`${agentPageHref(slug!,agent,'learning')}#set-h-skills`;
 return <div className="apps-reach" id="apps-reach">
  {firstReading(read)?<p className="apps-reach__line" role="status">{say('reachReading')}</p>
   :skills.length>0?<section aria-labelledby="apps-reach-h"><h5 className="apps-reach__h" id="apps-reach-h">{say('reachSkills')}</h5>
    <ul className="apps-reach__list">{skills.map(skill=><li key={skill.name} className="apps-reach__skill">
     {slug?<Link className="link-btn apps-reach__name" href={skillHref(skill)} onClick={leave}><code dir="ltr">{skill.name}</code></Link>:<code dir="ltr" className="apps-reach__name">{skill.name}</code>}
     {skill.description&&<span dir="auto">{skill.description}</span>}
     <span>{skill.agents.map((agent,index)=><Fragment key={agent.id}>{index>0&&', '}
      {slug&&agentHref(skill,agent.id)?<Link className="link-btn" href={agentHref(skill,agent.id)!} onClick={leave}><bdi>{agent.name}</bdi></Link>:<bdi>{agent.name}</bdi>}</Fragment>)}</span>
    </li>)}</ul></section>
   :<p className="apps-reach__line" id="apps-reach-none">{unread?<><span>{say('reachUnread')}</span> <TryAgain again={read.again} asking={read.asking}/></>:say('reachNothing')}</p>}
  {own&&<p className="apps-reach__line" id="apps-reach-own-line">{owner?<>{say('reachOwn')}{' '}<To place={place} step={{open:own.key}} className="btn btn--secondary btn--sm" id="apps-reach-own">{say('reachOwnDo')}</To></>:say('reachOwnAsk')}</p>}
 </div>;
}

async function ask(body:Record<string,unknown>) {
 try {
  const response=await fetch('/api/company-apps',{method:'POST',headers:{'Content-Type':'application/json',...(Reflect.get(body,'action')==='poll'?{[pollHeader]:'1'}:{})},body:JSON.stringify(body)});
  return {ok:response.ok,lost:lostAsk(response.status),body:await response.json().catch(()=>({})) as Record<string,unknown>};
 } catch { return {ok:false,lost:lostAsk(),body:{}}; }
}
async function askServer(body:Record<string,unknown>) {
 try {
  const response=await fetch('/api/company-servers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {ok:response.ok,body:await response.json().catch(()=>({})) as Record<string,unknown>};
 } catch { return {ok:false,body:{}}; }
}
// A sign-in Hermes keeps for fifteen minutes is followed at most that long.
const pollEvery=2000, pollFor=15*60*1000;
// The address a person pastes from the last page of a sign-in that ends on their own computer (#4621), in the request's body.
const finishSignIn=(company:string,agent:string,app:string)=>async(address:string):Promise<PasteResult>=>{
 const answer=await ask({company,agent,app,action:'finish',address});
 return answer.ok?{connected:answer.body.status==='connected'}:{error:`error.${String(answer.body.error||'appsFailed')}`};
};
// A step that was added but did not connect: the fixed line, and the Engine's own reason under it when its test gave one
// (#947). The reason is the Engine's words, redacted there, so it is drawn in its own direction and never translated.
type Failure={key:string,reason:string};
const failureKey=(failure:string|Failure)=>typeof failure==='string'?failure:failure.key;
const failureReason=(failure:string|Failure)=>typeof failure==='string'?'':failure.reason;
const reasonIn=(body:Record<string,unknown>)=>typeof body.reason==='string'?body.reason:'';
const Why=({said}:{said:string})=>said?<><br/><span dir="auto">{said}</span></>:null;

// The one sign-in the Owner asked for, for every Agent it is for (#4449): `following` is the Agent it runs in, whose
// window is open; `one` says the press was one Agent's own, on its row.
// `paste`: its vendor's last page does not open, and the person pastes that page's address (#4621).
type Run={agents:string[],following:string|null,one:boolean,paste?:boolean};
const idle:Run={agents:[],following:null,one:false};
// The Agents an answer says have the App now, or those that were asked for.
const havingIn=(body:Record<string,unknown>,asked:string[])=>Array.isArray(body.agents)?body.agents.filter((id):id is string=>typeof id==='string'):asked;

// Who added the App to the Company and when, and who last signed it in (#2519), from the Activity log's own rows
// (lib/app-history.mjs), read again whenever the App's state for its Agents changes. An App with no row reads as unknown;
// a log that cannot be read now leaves the lines out, a read again that fails included. A read is kept with the Company
// and App it is of, so a page that changes App in place never shows another App's lines, even for a moment.
type AppEvent={by:string|null,at:string,given?:{agent:string|null}};
type AppHistory={added:AppEvent|null,connected:AppEvent|null};
function useAppHistory(company:string,app:string,changed:string) {
 const of=`${company}/${app}`;
 const [read,setRead]=useState<{of:string,history:AppHistory|null}|null>(null); const [reads]=useState(readOrder);
 useEffect(()=>reads.ask(signal=>fetch(`/api/company-apps?${new URLSearchParams({company,history:app})}`,{cache:'no-store',signal})
  .then(async answer=>answer.ok?await answer.json() as {history?:AppHistory}:null),body=>setRead({of,history:body.history??null}),{failed:()=>setRead({of,history:null})}),[company,app,changed,of,reads]);
 return read?.of===of?read.history:null;
}
// What a change of the App for its Agents reads as, so the history is read again after a sign-in or a turn-off; a test
// that is still running is no change.
const agentStatesKey=(agents:AppAgent[])=>agents.map(agent=>`${agent.id}:${agent.state==='checking'||agent.state==='unchecked'?'on':agent.state}`).join();
function SaidAt({at}:{at:string}) { const {zone,when}=useSaidWhen(at); return <time dateTime={at} data-utc={zone}>{when}</time>; }
function HistoryLine({event,say,id,none}:{event:AppEvent|null,say:Say,id:string,none?:string}) {
 if(!event) return <dd id={id}>{none??say('historyUnknown')}</dd>;
 const by=event.by??say('historySomeone');
 return <dd id={id}>{event.given?named(say('historyGiven'),by,event.given.agent??say('historyAnAgent')):<bdi>{by}</bdi>} · <SaidAt at={event.at}/></dd>;
}

// Each picked Agent's outcome of an Add of the Owner's own server that did not end connected for every one of them (#2608),
// with the App it added. `log` says its Activity log line was not written though the server is on (`missing`), or that
// this Add wrote the line an earlier one could not (`written`, #3042), or that the line was finished from these outcomes
// (`finished`, #3111), or that it was not, the log holding a newer line for it (`present`).
type Outcome={agent:string,state:string,reason:string,log?:'missing'|'written'|'finished'|'present'};
type AddResults={of:string,list:Outcome[],added:string};
// Which Agent's Test the pane shows: a connected one, then one that listed its tools and could not reach its service (#5145).
const telling=(body:Record<string,unknown>)=>body.state==='connected'?2:Array.isArray(body.tools)&&body.tools.length?1:0;
const resultWord=(one:Outcome)=>one.state==='connected'?'ownResultConnected':one.state==='waiting'?'ownResultWaiting':one.state==='attention'?'ownResultAttention'
 :one.state==='had'?one.log==='written'?'ownResultLogWritten':'ownResultHad':one.state==='failed'?'ownResultFailed':'ownResultUnchecked';
// The outcomes, each Agent's line and the Engine's reason under it. An Agent whose Activity line is missing gets a button
// that writes it (#3111): the App's page a preset's form became (Odoo) has no Add for an Agent that has the server on, so
// the line is finished here, by a step that checks the server is still on for that Agent and sends no key again.
// The panel is moved into view and focused when it shows a new Add's outcomes, on the form or on the App's page it became.
function AddResultsPanel({results,setResults,company,nameOf,say,open}:{results:AddResults,setResults:Dispatch<SetStateAction<AddResults|null>>,company:string,nameOf:(id:string)=>string,say:Say,open?:(key:string)=>void}) {
 const panel=useRef<HTMLElement>(null);
 const [writing,setWriting]=useState<string|null>(null); const [refused,setRefused]=useState<Record<string,string>>({});
 useEffect(()=>{ panel.current?.scrollIntoView?.({block:'nearest'}); panel.current?.focus({preventScroll:true}); },[results]);
 const write=async(agent:string)=>{
  if(writing) return;
  setWriting(agent); setRefused(was=>{ const next={...was}; delete next[agent]; return next; });
  const asked=results;
  const answer=await ask({company,agent,app:results.added,action:'record'});
  setWriting(null);
  if(!answer.ok) { setRefused(was=>({...was,[agent]:`error.${String(answer.body.error||'appsFailed')}`})); return; }
  // `present`: the log holds a newer line for it, written meanwhile in another tab. The answer is of the outcomes it was
  // asked from: outcomes a later step dismissed or a later Add replaced stay as they are now.
  setResults(now=>now!==asked?now:{...asked,list:asked.list.map(one=>one.agent===agent?{...one,log:answer.body.log==='written'?'finished':'present'}:one)});
 };
 // Agents whose Add ended alike share one line (#4458); one whose Activity line has something to do or to say keeps its own.
 const lines=results.list.reduce<Outcome[][]>((all,one)=>{ const like=one.log?undefined:all.find(([first])=>!first.log&&resultWord(first)===resultWord(one)&&first.reason===one.reason); if(like) like.push(one); else all.push([one]); return all; },[]);
 // When no Agent's line was written it is said once above them, and each keeps its button.
 const noLine=Boolean(results.added)&&results.list.length>1&&results.list.every(one=>one.log==='missing');
 return <section ref={panel} className="apps-sec" id="own-results" tabIndex={-1} role="status" aria-labelledby="own-results-h"><h4 className="apps-sec__h" id="own-results-h">{say('ownResults')}</h4>
  {noLine&&<p className="set-hint" id="own-results-log">{say('ownResultLogNone')}</p>}
  <ul className="panel-card own-results">{lines.map(([one,...alike])=><li key={one.agent} id={`own-result-${one.agent}`} className={one.state==='failed'||one.log==='missing'?'is-off':one.state==='connected'||one.state==='had'?undefined:'is-wait'}>
   {named(say(resultWord(one)),[one,...alike].map(each=>nameOf(each.agent)).join(say('namesSep')))}<Why said={one.reason}/>
   {one.log==='missing'&&results.added&&<>{noLine?' ':<><br/><span id={`own-result-log-${one.agent}`}>{say('ownResultLogMissing')}</span>{' '}</>}
    <button type="button" className="btn btn--secondary btn--sm" id={`own-result-write-${one.agent}`} aria-describedby={noLine?`own-result-${one.agent}`:`own-result-log-${one.agent}`} aria-disabled={writing!==null||undefined} aria-busy={writing===one.agent||undefined} onClick={()=>void write(one.agent)}>{say(writing===one.agent?'ownResultLogWriting':'ownResultLogWrite')}</button>
    {refused[one.agent]&&<><br/><span className="set-err" role="alert" id={`own-result-write-err-${one.agent}`}>{named(say(refused[one.agent]),nameOf(one.agent))}</span></>}</>}
   {(one.log==='finished'||one.log==='present')&&<><br/><span id={`own-result-log-${one.agent}`}>{say(one.log==='finished'?'ownResultLogFinished':'ownResultLogPresent')}</span></>}</li>)}</ul>
  {open&&results.added&&<div><button type="button" className="btn btn--secondary btn--sm" id="own-results-open" onClick={()=>open(results.added)}><span>{named(say('takenOpen'),results.added)}</span></button></div>}</section>;
}

export function AppDetail(props:{place:AppsPlace,company:string,owner:boolean,item:AppItem,text:Text,failed:boolean,agent?:string}) {
 // The page opens at its top: pressed far down the list, it stood where the list had been scrolled to, with its name and
 // what it does off the screen (#4138).
 useEffect(()=>{ document.getElementById('apps-back')?.scrollIntoView?.({block:'center'}); },[props.item.key]);
 // The outcomes of an Add are held here, above the switch below (#3042): a preset's card (Odoo) becomes the added server's
 // own card once the list is read again after the Add, so its form gives way to the App's page, which shows them still.
 // They are the App's they were given for only.
 const [results,setResults]=useState<AddResults|null>(null);
 const held=results?.of===props.item.key?results:null;
 // The card that adds a server is a form, not a connection: it has no Agent state yet. Each view keeps its own hooks.
 return props.item.source==='own'?<OwnTool place={props.place} company={props.company} owner={props.owner} item={props.item} text={props.text} agent={props.agent} results={held} setResults={setResults}/>:<CatalogueDetail {...props} results={held} setResults={setResults}/>;
}
function CatalogueDetail({place,company,owner,item,text,failed,agent:askedFor,results,setResults}:{place:AppsPlace,company:string,owner:boolean,item:AppItem,text:Text,failed:boolean,agent?:string,results?:AddResults|null,setResults?:Dispatch<SetStateAction<AddResults|null>>}) {
 const say=sayer(text); const redraw=useSettingsRedraw(); const reader=useAppsReader(company);
 const [run,setRun]=useState<Run>(idle); const [asking,setAsking]=useState(false); const [error,setError]=useState<string|Failure>(failed?'signInFailed':'');
 const [token,setToken]=useState(''); const [values,setValues]=useState<Record<string,string>>({}); const [keys,setKeys]=useState<Record<string,string>>({});
 const own=item.agents.filter(agent=>agent.own);
 // A command server's keys are kept by the Engine only, so turning it on for an agent asks for their values again (#1021,
 // #1037); the card lists their names and never a stored value. Each Agent's own server names its own keys, so a connect
 // asks for the names of the Agents it turns the server on for, and sends each Agent its own.
 const keysOf=(id:string)=>item.auth==='command'?item.agents.find(agent=>agent.id===id)?.keys??item.keys??[]:[];
 const keyNames=item.auth==='command'?[...new Set([...(item.keys??[]),...own.flatMap(agent=>agent.keys??[])])]:[];
 // The Agent that asked for the app (a connect card, its Connected tools) is the one picked, else the main Agent.
 const [picks,setPicks]=useState<string[]>(()=>own.some(agent=>agent.id===askedFor)?[askedFor!]:own.filter(agent=>agent.main).map(agent=>agent.id)); const [pickError,setPickError]=useState(false);
 const [pending,startTransition]=useTransition();
 const focusNext=useRef<string|null>(null);
 const state=item.state; const on=state!=='off'; const waiting=run.following!==null;
 const history=useAppHistory(company,item.key,agentStatesKey(item.agents));
 // A server with no sign-in, a token or a command in the work sandbox is turned on at the click: no vendor window opens.
 const direct=item.auth==='none'||item.auth==='header'||item.auth==='command';
 const custom=item.source==='custom';
 // Each address the Agents' own profiles hold under this name, with the Agents that hold it (#2607).
 const addresses=[...new Map(item.agents.filter(agent=>agent.own&&agent.url).map(agent=>[agent.url!,item.agents.filter(other=>other.own&&other.url===agent.url).map(other=>other.name)])).entries()].map(([url,agents])=>({url,agents}));
 const nameOf=(id:string)=>item.agents.find(agent=>agent.id===id)?.name??'';
 const names=(ids:string[])=>ids.map(nameOf).join(say('namesSep'));
 // A key given as a file (#1022) is marked as one beside its value input, so the Administrator pastes the file's text. Each
 // picked Agent's own server says which of its keys are files (one not on it yet takes the card's entry, as a connect
 // copies it): every picked Agent that reads the key takes it as a file, or the mark names the ones that do.
 const filesOf=(id:string)=>{ const agent=item.agents.find(one=>one.id===id); return agent?.keys?agent.files??[]:item.files??[]; };
 const fileNote=Object.fromEntries(keyNames.flatMap(name=>{
  const readers=picks.filter(id=>keysOf(id).includes(name)); const asFile=readers.filter(id=>filesOf(id).includes(name));
  return !readers.length&&item.files?.includes(name)?[[name,say('keyFileTag')]]:!asFile.length?[]:[[name,asFile.length===readers.length?say('keyFileTag'):say('keyFileFor',names(asFile))]];
 })) as Record<string,string>;
 // After a refresh draws the page again, the keyboard goes where the step left it.
 useEffect(()=>{ const id=focusNext.current; if(id&&document.getElementById(id)) { focusNext.current=null; document.getElementById(id)?.focus(); } });
 // Settings draws its apps on the server and reads them again with the page, at the address it shows (#3063); the
 // sidebar's count and the sheet read them in the browser.
 const address=place.kind==='address';
 const refreshApps=()=>{ void appsChanged(reader,{tests:true}); if(address) redraw.inPlace(); };
 // A test the Engine never answered is asked again as its page opens (#1025): the card's Try again is one click to the
 // test of this app alone (#1363). Once per page, so a test that stays unchecked never loops.
 const retest=()=>{ retestApp(reader,item.key); };
 const retried=useRef(false);
 useEffect(()=>{ if(retried.current||state!=='unchecked') return; retried.current=true; retestApp(reader,item.key); },[state,reader,item.key]);
 // The sign-in being followed, for the page closing under it (the sheet closed, Settings left): it is cancelled and the
 // person told. A browser lets no page close the vendor's window once it shows the vendor (its opener is cut, so the vendor
 // can never move this page), so it is theirs to close (#4791).
 const followed=useRef<{company:string,agent:string,app:string,said:string}|null>(null);
 // Cancel was pressed: its own answer says how the sign-in ended, not a poll already on its way nor the page closing.
 const cancelling=useRef(false);
 useEffect(()=>{ followed.current=run.following?{company,agent:run.following,app:item.key,said:say('signInCancelled',item.name)}:null; });
 useEffect(()=>()=>{
  const left=followed.current; if(!left||cancelling.current) return;
  cancelLeft({company:left.company,agent:left.agent,app:left.app},left.said);
 },[]);
 // While the vendor's window is open the sign-in is followed until it connects, fails, or the page closes. It follows the
 // Agent, not the render: the poll reads the latest run and words from a ref, so a draw that changes nothing about the
 // sign-in neither restarts the timer nor drops an answer already on its way.
 // The App is connected for these Agents: said once, naming each, and its states are read and tested again.
 const connected=(ids:string[],one:boolean)=>{
  if(one&&ids.length===1) toast(say('agentCanUse',nameOf(ids[0]),item.name)); else toast(say('connectedNames',item.name,names(ids)));
  focusNext.current=one?`app-ag-${run.following??ids[0]}`:'apps-done';
  refreshApps();
 };
 const following=useRef({run,refreshApps,connected});
 useEffect(()=>{ following.current={run,refreshApps,connected}; });
 useEffect(()=>{
  const agent=run.following;
  if(!agent) return;
  let stopped=false, timer:ReturnType<typeof setTimeout>|undefined; const until=Date.now()+pollFor, again=askedAgain();
  const poll=async()=>{
   const answer=await ask({company,agent,app:item.key,action:'poll'});
   if(stopped||cancelling.current) return;
   const now=following.current;
   const status=String(answer.body.status||'');
   if((again(answer.lost)||answer.ok&&status==='waiting')&&Date.now()<until) { timer=setTimeout(poll,pollEvery); return; }
   if(!(answer.ok&&status==='connected')) {
    setError(answer.ok?'signInFailed':`error.${String(answer.body.error||'appsFailed')}`);
    // The App is in the Agents' settings from the press, so the list is read again whatever the sign-in came to.
    setRun(idle); now.refreshApps();
    return;
   }
   setRun(idle); now.connected(havingIn(answer.body,now.run.agents),now.run.one);
  };
  timer=setTimeout(poll,pollEvery);
  return ()=>{ stopped=true; clearTimeout(timer); };
 },[run.following,company,item.key,item.name]);
 // The vendor's window is opened at the click, before the answer, so the browser lets it open; it is pointed at the
 // vendor once gtmworks has the sign-in page, and never knows this page. A token or no-sign-in server turns on without a
 // window: its reach is the answer. Nor does an App another Agent is signed in to (#4449): its sign-in is given to the
 // Agents asked for, and only if the vendor no longer takes it is a window needed after all. A browser that blocks that late
 // window is told so, and the next press opens it first.
 const windowFirst=useRef(false);
 const ready=(ids:string[])=>{
  if(item.auth==='header'&&!token.trim()) { setError('tokenNeeded'); return false; }
  if(ids.some(id=>keysOf(id).some(name=>!keys[name]?.length))) { setError('keysNeeded'); return false; }
  const missing=(item.fields||[]).find(field=>field.required&&!values[field.name]?.trim());
  if(missing) { setError('envRequired'); return false; }
  return true;
 };
 // A vendor that refuses dynamic registration, on an install with no client of its own yet (#914): no sign-in can
 // start, so no window opens; the page says what the install owner adds first.
 const clientNeeded=item.clientNeeded;
 const connect=(ids:string[],one:boolean)=>startTransition(async()=>{
  const agent=ids[0]; if(!agent||!ready(ids)) return;
  if(clientNeeded) { setError('error.appsClientNeeded'); return; }
  setError('');
  const body={company,app:item.key,action:'connect',...(item.fields?.length?{fields:values}:{}),...(item.auth==='header'?{token}:{})};
  const keysFor=(id:string)=>{ const named=keysOf(id); return named.length?{keys:named.map(name=>({name,value:keys[name]??''}))}:{}; };
  if(direct) {
   const doneNow:string[]=[];
   for(const id of ids) {
    const answer=await ask({...body,...keysFor(id),agent:id});
    // An App removed meanwhile (#2614) reads again, so the page no longer offers what is gone.
    if(!answer.ok) { setError(`error.${String(answer.body.error||'appsFailed')}`); if(doneNow.length||answer.body.error==='appsGone') refreshApps(); return; }
    if(answer.body.status!=='connected') { setError({key:'connectAttention',reason:reasonIn(answer.body)}); refreshApps(); return; }
    doneNow.push(id);
   }
   setToken(''); setKeys({}); setRun(idle); refreshApps();
   if(one&&ids.length===1) { toast(say('agentCanUse',nameOf(agent),item.name)); focusNext.current=`app-ag-${agent}`; }
   else { toast(say('connectedNames',item.name,names(doneNow))); focusNext.current='apps-done'; }
   return;
  }
  // A blocked window starts no sign-in, and the page stays where it is.
  const signedIn=!windowFirst.current&&own.some(other=>other.state==='connected'||other.state==='checking');
  let opened=signedIn?null:window.open('about:blank','_blank');
  if(!signedIn&&!opened) { setError('popupBlocked'); return; }
  const answer=await ask({...body,agent,...(ids.length>1?{agents:ids}:{})});
  if(!answer.ok) { opened?.close(); setError(`error.${String(answer.body.error||'appsFailed')}`); return; }
  if(typeof answer.body.url!=='string') { opened?.close(); windowFirst.current=false; connected(havingIn(answer.body,ids),one); return; }
  opened??=window.open('about:blank','_blank');
  if(!opened) { windowFirst.current=true; setError('popupBlocked'); await ask({company,agent,app:item.key,action:'cancel'}); return; }
  windowFirst.current=false;
  opened.opener=null; opened.location.href=answer.body.url; cancelling.current=false; setRun({agents:ids,following:agent,one,paste:answer.body.paste===true});
 });
 // The page follows the sign-in no more from the press, and says what the server answers: one that had just finished is
 // connected, never cancelled. No transition: one stays pending through the refresh, and the page would say "Connecting…".
 const cancel=async()=>{
  const agent=run.following; if(!agent||cancelling.current) return;
  cancelling.current=true;
  // Cancel leaves the footer as the sign-in ends: Connect has the keyboard in its place (#3518).
  focusNext.current='app-connect';
  const answer=await ask({company,agent,app:item.key,action:'cancel'});
  // Which Agents have it is the poll's to say: another tab may have signed in for others than the ones picked here.
  const ended=answer.ok&&answer.body.status==='connected'?await ask({company,agent,app:item.key,action:'poll'}):null;
  setRun(idle);
  if(ended?.ok&&ended.body.status==='connected') { connected(havingIn(ended.body,run.agents),run.one); return; }
  if(ended) { refreshApps(); return; }
  if(answer.ok) toast(say('signInCancelled',item.name),{icon:'x'}); else setError(`error.${String(answer.body.error||'appsFailed')}`);
  refreshApps();
 };
 // A rotated key (#1023): only the values typed are sent, by name, to each Agent that has the server on and reads that
 // key, one after the other; a key left empty keeps its value. An Agent with it off is left to its switch, which asks for
 // every value, since its keys were removed when it was turned off.
 const holding=own.filter(agent=>agent.state!=='off'&&agent.state!==null);
 // A Token App's token replaced for every Agent that has it on (#2851): each Agent's profile keeps its own copy, so the
 // new one is sent to each in turn, and the page says which took it. One that is off takes the token typed when it is
 // turned on again.
 const [replacing,setReplacing]=useState(false);
 const replaceToken=()=>startTransition(async()=>{
  if(!token.trim()) { setError('tokenReplaceNone'); document.getElementById('app-token')?.focus(); return; }
  setError(''); setReplacing(true);
  const done:string[]=[];
  for(const agent of holding) {
   const answer=await ask({company,agent:agent.id,app:item.key,action:'rotate',token});
   if(!answer.ok) { setReplacing(false); setError(`error.${String(answer.body.error||'appsFailed')}`); if(done.length) toast(say('tokenReplaced',names(done))); refreshApps(); return; }
   done.push(agent.id);
   // A server that refused the new token stops the round: the Agents after it keep the token that works. One the Engine
   // has not tested yet holds the new token too, so the round goes on (#2851).
   if(answer.body.status==='attention') { setReplacing(false); setError({key:'connectAttention',reason:reasonIn(answer.body)}); toast(say('tokenReplaced',names(done))); refreshApps(); return; }
  }
  setReplacing(false); setToken('');
  if(done.length) toast(say('tokenReplaced',names(done)));
  refreshApps();
 });
 const rotate=()=>startTransition(async()=>{
  const typed=keyNames.filter(name=>keys[name]?.length);
  if(!typed.length) { setError('keysReplaceNone'); return; }
  setError('');
  const done:string[]=[];
  for(const agent of holding) {
   const reads=typed.filter(name=>keysOf(agent.id).includes(name));
   if(!reads.length) continue;
   const answer=await ask({company,agent:agent.id,app:item.key,action:'rotate',keys:reads.map(name=>({name,value:keys[name]}))});
   if(!answer.ok) { setError(`error.${String(answer.body.error||'appsFailed')}`); if(done.length) refreshApps(); return; }
   if(answer.body.status!=='connected') { setError({key:'connectAttention',reason:reasonIn(answer.body)}); refreshApps(); return; }
   done.push(agent.id);
  }
  setKeys({});
  if(done.length) toast(say('keysReplaced',typed.join(say('namesSep')),names(done)));
  refreshApps();
 });
 const turnOff=(agent:AppAgent)=>startTransition(async()=>{
  setError('');
  const answer=await ask({company,agent:agent.id,app:item.key,action:'disconnect'});
  if(!answer.ok) { setError(`error.${String(answer.body.error||'appsFailed')}`); return; }
  // Removed meanwhile in another tab or by another Administrator (#2614): nothing was turned off here, and the page reads again.
  if(answer.body.status==='gone') { toast(say('alreadyGone',item.name),{icon:'x'}); refreshApps(); return; }
  toast(say('agentCannotUse',agent.name,item.name),{icon:'x'});
  focusNext.current=`app-ag-${agent.id}`;
  refreshApps();
 });
 const disconnect=()=>startTransition(async()=>{
  const answer=await ask({company,app:item.key,action:'disconnect'});
  if(!answer.ok) { setError(`error.${String(answer.body.error||'appsFailed')}`); return; }
  // Already gone everywhere (#2614): it says so, never that this press removed it.
  toast(say(answer.body.status==='gone'?'alreadyGone':custom?'removed':'disconnected',item.name),{icon:'x'});
  if(place.kind==='address') redraw.to(settingsHref(place.slug,'apps')); else place.back(item.key);
  void appsChanged(reader,{tests:true});
 });
 const busy=pending||waiting;
 // An Add's outcomes (AppDetail) tell what that Add did; a step taken on this page changes it, so they go (#3042).
 useEffect(()=>{ if(busy) setResults?.(null); },[busy,setResults]);
 // One sign-in is one server's: of Agents that hold two servers under one name (#2607), those of the first are signed in,
 // and the page still offers the others their own.
 const oneServer=(ids:string[])=>{ const urlOf=(id?:string)=>own.find(agent=>agent.id===id)?.url; return item.auth==='oauth'?ids.filter(id=>(urlOf(id)??urlOf(ids[0]))===urlOf(ids[0])):ids; };
 // Connect on an app that is off signs in for every picked Agent, in the list's order; none picked is said first.
 const connectPicked=()=>{
  const ids=own.filter(agent=>picks.includes(agent.id)).map(agent=>agent.id);
  if(!ids.length) { setPickError(true); document.getElementById(`app-pick-${own[0]?.id}`)?.focus(); return; }
  connect(oneServer(ids),false);
 };
 // The picks are fixed while a sign-in runs: it is theirs.
 const pick=(id:string)=>{ if(busy) return; const next=picks.includes(id)?picks.filter(other=>other!==id):[...picks,id]; setPicks(next); if(next.length) setPickError(false); };
 // The Agents that lose it on Disconnect: with the app on, at least one.
 const having=own.filter(agent=>agent.state!==null&&agent.state!=='off');
 const sharedWith=(agent:AppAgent)=>(item.agents.find(other=>other.own&&other.connection===agent.connection)??item.agents.find(other=>other.main))?.name??'';
 // A row says what its switch does not (#4458): on and off are the switch's to say, and what every Agent that has the App
 // shares (its sign-in stopped working, the Engine's one reason) stands once at the top of the page.
 const alike=having.every(agent=>agent.state===state);
 const line=(agent:AppAgent)=>!agent.own?named(say('agentShares'),sharedWith(agent)):agent.state===null?say('agentUnread')
  :alike||agent.state==='connected'||agent.state==='off'?null:say(agent.state==='checking'?'stateChecking':stateWord[agent.state]!);
 const reasons=new Set(having.map(agent=>agent.reason??'')); const oneReason=alike&&state==='attention'&&reasons.size===1?[...reasons][0]:'';
 // With no switch to read, "Who uses it" lists those that do.
 const users=owner?item.agents:item.agents.filter(agent=>agent.state!=='off');
 // Agents with one line between them (they share another's apps, or can't be read) stand under it, said once.
 const under=(list:AppAgent[],title:ReactNode)=>list.length>1?[{title,list}]:[];
 const together=[...[...new Set(users.filter(agent=>!agent.own).map(sharedWith))].flatMap(name=>under(users.filter(agent=>!agent.own&&sharedWith(agent)===name),named(say('agentsShare'),name))),
  ...under(users.filter(agent=>agent.own&&agent.state===null),say('agentsUnread'))];
 const apart=users.filter(agent=>!together.some(each=>each.list.includes(agent)));
 const row=(agent:AppAgent,told=false)=>{ const said=told?null:line(agent); return <li key={agent.id} className="panel-row">{face(agent)}
  <span className="panel-row__text"><span className="panel-row__t" id={`app-ag-t-${agent.id}`}><bdi>{agent.name}</bdi></span>{said&&<span className="panel-row__d">{said}</span>}
   {agent.state==='attention'&&agent.reason&&!oneReason&&<span className="panel-row__d" dir="auto">{agent.reason}</span>}</span>
  {owner&&agent.own&&needsSignIn(agent.state)&&<button type="button" className="btn btn--secondary btn--sm" id={`app-ag-re-${agent.id}`} aria-label={say(agent.state==='waiting'?'signInFor':'reconnectFor',agent.name)} aria-disabled={busy} onClick={()=>{ if(!busy) connect([agent.id],true); }}>{say(agent.state==='waiting'?'signInDo':'reconnect')}</button>}
  {owner&&agent.own&&agent.state!==null&&<button type="button" className="switch" role="switch" id={`app-ag-${agent.id}`} aria-checked={agent.state!=='off'} aria-labelledby={`app-ag-t-${agent.id}`} aria-disabled={busy}
   onClick={()=>{ if(busy) return; if(agent.state==='off') connect([agent.id],true); else turnOff(agent); }}/>}</li>; };
 const back=<To place={place} step={{back:item.key}} stay={busy} className="btn btn--secondary" id="app-cancel">{say(owner&&state==='off'?'cancel':'done')}</To>;
 return <>
  <header className="apps-head">
   <div className="sheet__top"><To place={place} step={{back:item.key}} stay={busy} className="circle-btn" id="apps-back" aria-label={say('back')}><SettingsIcon name="back"/></To>
    <h3 {...titled(place)} tabIndex={-1}>{on?<bdi>{item.name}</bdi>:named(say('connectTitle'),item.name)}</h3>
    {/* Any other state is a note under the name, which says what to do about it. */}
    {state==='connected'&&<span className="sheet__meta"><span className="badge"><SettingsIcon name="check"/>{say('stateConnected')}</span></span>}
    {state==='checking'&&<span className="sheet__meta"><span className="badge" role="status">{say('stateChecking')}</span></span>}<Close place={place}/></div>
  </header>
  <div className="apps-body apps-detail">
   <div className="app-hero"><AppTile app={item} size="lg"/><p>{item.use}</p></div>
   {custom&&item.docs&&<Guide href={item.docs}>{say('guide')}</Guide>}
   {item.care&&<p className="ro-note sov-warn" role="note"><SettingsIcon name="shield"/><span>{say(item.care==='money'?'careMoney':'careCustomers')}</span></p>}
   {state==='attention'&&<p className="ro-note sov-warn" role="note"><SettingsIcon name="shield"/><span>{say(notTheSignIn(item.auth,reasons)?'attentionSilent':'attentionNote')}<Why said={oneReason}/></span></p>}
   {state==='waiting'&&<p className="ro-note" role="note"><SettingsIcon name="shield"/><span>{say('waitingNote')}</span></p>}
   {state==='unchecked'&&<p className="ro-note" role="status"><SettingsIcon name="shield"/><span>{say('stateUnchecked')}</span></p>}
   {clientNeeded&&<p className="ro-note sov-warn" role="note" id="app-client-needed"><SettingsIcon name="shield"/><span>{named(say('clientNeeded'),item.name)}{' '}
    <a href={clientNeeded.guide} target="_blank" rel="noopener noreferrer" id="app-client-guide">{say('clientGuide')}</a></span></p>}
   <dl className="kv app-kv">
    <div className="kv__row"><dt>{say('can')}</dt><dd>{item.can}</dd></div>
    {item.auth!=='oauth'&&<div className="kv__row"><dt>{say('kind')}</dt><dd>{say(item.auth==='header'?'kindHeader':item.auth==='command'?'kindCommand':'kindNone')}</dd></div>}
    {/* A command server (#459) shows the command it runs in the work sandbox, as the Owner typed it; its keys are named
        under Keys, never with a value (#1021). */}
    {item.auth==='command'&&item.command&&<div className="kv__row"><dt>{say('command')}</dt><dd><code dir="ltr" id="app-command">{[item.command,...item.args??[]].map(word=>word===''||/\s|'/.test(word)?`'${word.replaceAll("'","'\\''")}'`:word).join(' ')}</code></dd></div>}
    {/* A server an Administrator added names its address (#2607); when two Agents hold two servers under its name, each is named. */}
    {custom&&addresses.length===1&&<div className="kv__row"><dt>{say('address')}</dt><dd><code dir="ltr" id="app-address">{addresses[0].url}</code></dd></div>}
    {custom&&addresses.length>1&&<div className="kv__row"><dt>{say('address')}</dt><dd id="app-address"><p className="ro-note sov-warn" role="note"><SettingsIcon name="shield"/><span>{say('addressSplit')}</span></p>
     <ul className="app-address">{addresses.map(one=><li key={one.url}><code dir="ltr">{one.url}</code> · {one.agents.join(say('namesSep'))}</li>)}</ul></dd></div>}
    {item.auth==='oauth'&&<div className="kv__row"><dt>{say('signIn')}</dt><dd>{named(say('signInLine'),item.name)}</dd></div>}
    {on&&history&&<div className="kv__row"><dt>{say('historyAdded')}</dt><HistoryLine event={history.added} say={say} id="app-added"/></div>}
    {on&&history&&item.auth==='oauth'&&<div className="kv__row"><dt>{say('historySignedIn')}</dt>
     <HistoryLine event={history.connected} say={say} id="app-signed-in" none={state==='waiting'&&!history.connected?say('historyNotSignedIn'):undefined}/></div>}
   </dl>
   {owner&&item.auth==='command'&&keyNames.length>0&&<section className="apps-sec" aria-labelledby="app-keys-h"><h4 className="apps-sec__h" id="app-keys-h">{say('keys')}</h4>
    <div className="panel-card own-form">{keyNames.map(name=><label key={name} className="set-field"><span><code dir="ltr">{name}</code>{fileNote[name]&&<span className="muted"> ({fileNote[name]})</span>}</span>
     <textarea id={`app-key-${name}`} rows={1} className="key-value" autoComplete="off" aria-label={`${say('keyValue')} ${name}`} aria-describedby="app-keys-hint" value={keys[name]??''} onChange={event=>setKeys({...keys,[name]:event.target.value})}/></label>)}
     <p className="set-hint" id="app-keys-hint">{say(own.some(agent=>agent.state==='off')?'keysAgain':'kept')}</p>
     {holding.length>0&&<><p className="set-hint" id="app-keys-replace-hint">{say('keysReplaceHint')}</p>
      <div><button type="button" className="btn btn--secondary btn--sm" id="app-keys-replace" aria-describedby="app-keys-replace-hint" aria-disabled={busy} onClick={()=>{ if(!busy) rotate(); }}>{say('keysReplace')}</button></div></>}</div></section>}
   {owner&&item.auth==='header'&&<section className="apps-sec" aria-labelledby="app-token-h"><h4 className="apps-sec__h" id="app-token-h">{say('token')}</h4>
    <div className="panel-card own-form"><div className="set-field"><input id="app-token" type="password" autoComplete="off" aria-labelledby="app-token-h" aria-describedby="app-token-hint" aria-invalid={failureKey(error)==='tokenReplaceNone'||undefined} value={token} onChange={event=>setToken(event.target.value)}/><span className="set-hint" id="app-token-hint">{say('kept')}</span></div>
     {holding.length>0&&<><p className="set-hint" id="app-token-replace-hint">{say('tokenReplaceHint')}</p>
      <div><button type="button" className="btn btn--secondary btn--sm" id="app-token-replace" aria-describedby="app-token-replace-hint" aria-disabled={busy} onClick={()=>{ if(!busy) replaceToken(); }}>{say(replacing?'replacing':'tokenReplace')}</button></div></>}</div></section>}
   {owner&&Boolean(item.fields?.length)&&<section className="apps-sec" aria-labelledby="app-env-h"><h4 className="apps-sec__h" id="app-env-h">{say('env')}</h4>
    <div className="panel-card own-form">{item.fields!.map(field=><label key={field.name} className="set-field"><span>{field.prompt||field.name}{field.required&&<span aria-hidden="true"> *</span>}</span>
     <input id={`app-env-${field.name}`} type={/(SECRET|KEY|TOKEN)$/.test(field.name)?'password':'text'} autoComplete="off" value={values[field.name]??''} onChange={event=>setValues({...values,[field.name]:event.target.value})}/></label>)}
     {item.wayBack&&<p className="set-hint" id="app-way-back">{named(say('wayBackHint'),item.name)} <code dir="ltr">{item.wayBack}</code></p>}</div></section>}
   {on?<section className="apps-sec" aria-labelledby="app-who-h"><h4 className="apps-sec__h" id="app-who-h">{say('whoUses')}</h4>
     {apart.length>0&&<ul className="panel-card">{apart.map(agent=>row(agent))}</ul>}
     {together.map((each,at)=><Fragment key={each.list[0].id}><p className="set-hint" id={`app-who-${at}`}>{each.title}</p>
      <ul className="panel-card" aria-labelledby={`app-who-${at}`}>{each.list.map(agent=>row(agent,true))}</ul></Fragment>)}</section>
    :owner&&<section className="apps-sec" aria-labelledby="app-pick-h"><h4 className="apps-sec__h" id="app-pick-h">{say('whoGets')} <span className="num muted">{picks.length}</span></h4>
     <div className="panel-card" role="group" aria-labelledby="app-pick-h" aria-describedby="app-pick-err">{own.map(agent=>{ const picked=picks.includes(agent.id);
      return <button key={agent.id} type="button" className="panel-row tm-pick" role="checkbox" id={`app-pick-${agent.id}`} aria-checked={picked} aria-disabled={busy||undefined} onClick={()=>pick(agent.id)}>
       {face(agent)}<span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi></span></span>
       <span className="tm-check" aria-hidden="true">{picked&&<ShellIcon name="check"/>}</span></button>; })}</div>
     <span className="set-err" id="app-pick-err" hidden={!pickError}>{say('pickOne')}</span></section>}
   {run.following&&(run.paste?<AppSignInPaste key={run.following} hint={named(say('pasteWaiting'),item.name)} say={say} finish={finishSignIn(company,run.following,item.key)}/>
    :<p className="set-hint" role="status">{named(say('waiting'),item.name)}</p>)}
   {error===`error.${agentsOlder}`?<p className="set-hint"><AgentsOlder company={company} onUpdated={()=>setError('')}/></p>:error&&<p className="set-err" role="alert">{say(failureKey(error),item.name)}<Why said={failureReason(error)}/></p>}
   {results&&setResults&&<AddResultsPanel results={results} setResults={setResults} company={company} nameOf={nameOf} say={say}/>}
   {/* A server the Owner added keeps Remove while it is off for every Agent: it is still in their profiles. */}
   {owner&&(on||custom)&&(asking?<div className="app-off" role="group" aria-labelledby="app-off-t"><p id="app-off-t">{named(say(custom?'removeAsk':'disconnectAsk'),item.name,names(having.map(agent=>agent.id)))}</p>
     <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" id="app-off-cancel" {...whileSaving(pending)} onClick={()=>{ if(!pending) { focusNext.current='app-off'; setAsking(false); } }}>{say('cancel')}</button>
      <button type="button" className="btn btn--primary btn--sm" id="app-off-go" {...whileSaving(pending)} aria-busy={pending||undefined} onClick={()=>{ if(!pending) disconnect(); }}>{say(pending?custom?'removing':'disconnecting':custom?'remove':'disconnect')}</button></div></div>
    :<div><button type="button" className="link-btn" id="app-off" onClick={()=>{ focusNext.current='app-off-cancel'; setAsking(true); }}>{say(custom?'remove':'disconnect')} <bdi>{item.name}</bdi></button></div>)}
  </div>
  <footer className="modal__foot modal__foot--end">
   {owner&&(state!=='connected'&&state!=='checking'||waiting)?<>{waiting?<button type="button" className="btn btn--secondary" id="app-wait-cancel" disabled={pending} onClick={()=>void cancel()}>{say('cancel')}</button>:back}
    {state==='unchecked'
     ?<button type="button" className="btn btn--primary" id="app-connect" aria-disabled={busy} onClick={()=>{ if(!busy) retest(); }}>{say('retry')}</button>
     :!clientNeeded&&<button type="button" className="btn btn--primary" id="app-connect" aria-disabled={busy} onClick={()=>{
      if(busy) return;
      if(state==='off') connectPicked();
      else connect(oneServer(own.filter(agent=>needsSignIn(agent.state)).map(agent=>agent.id)),false);
     }}>{busy?say('connecting'):say(state==='attention'?'reconnect':state==='waiting'?'signInDo':'connect')}</button>}</>
   :<To place={place} step={{back:item.key}} stay={busy} className="btn btn--primary" id="apps-done">{say('done')}</To>}
  </footer>
 </>;
}

// A guide that says how to run a server the Owner runs themselves (Open Design, docs/open-design.md), in a new tab.
// Before it is added the link says it comes first (#4458), or, for a server that starts by itself and asks for a key, where
// the key comes from (#4833); on its own page it is the guide alone.
function Guide({href,children}:{href:string,children:ReactNode}) {
 return <p className="set-hint"><a className="link-btn" id="app-guide" href={href} target="_blank" rel="noreferrer">{children}</a></p>;
}

// The Owner's own server (#458): a name, an address, the sign-in kind and, for a token, the token itself; or, as its own
// kind (#459), a command and its arguments, one per line, which run in the Company's work sandbox. Test adds it to the
// chosen Agent's profile and reads back the tools the server lists (names only); Add turns it on, and an OAuth server
// then opens the vendor's window as every app does. The token stays in this form's own state, so a Test and a refused Add
// keep it for the next press (#5472), until the tool is added or the form is left; gtmworks never stores or returns it.
// A preset (Open Design, decision 0079) opens the same form in the command kind with its name, command and arguments
// filled in, every one editable, and links the guide that says how to run it.
function OwnTool({place,company,owner,item,text,agent:askedFor,results,setResults}:{place:AppsPlace,company:string,owner:boolean,item:AppItem,text:Text,agent?:string,results:AddResults|null,setResults:Dispatch<SetStateAction<AddResults|null>>}) {
 const say=sayer(text); const redraw=useSettingsRedraw(); const reader=useAppsReader(company);
 const own=item.agents.filter(agent=>agent.own);
 const preset=item.preset;
 const [name,setName]=useState(preset?item.key:''); const [address,setAddress]=useState('');
 const [kind,setKind]=useState<'oauth'|'header'|'none'|'command'>(preset?'command':'oauth'); const [token,setToken]=useState('');
 const [command,setCommand]=useState(preset?.command??''); const [argLines,setArgLines]=useState(preset?.args.join('\n')??'');
 const [keyRows,setKeyRows]=useState<{name:string,value:string,file:boolean}[]>(preset?.keys?.map(key=>({name:key.name,value:'',file:!!key.file}))??[]);
 const title=preset?named(say('connectTitle'),item.name):say('ownName'); const intro=preset?item.use:say('ownIntro');
 const sandboxed=kind==='command';
 // One argument per line, each exactly as typed; an empty line is not an argument. A key row with neither a name nor a
 // value is not one; a name only or a value only is refused with the key rule.
 const keysOf=()=>keyRows.filter(row=>row.name!==''||row.value!=='').map(row=>({name:row.name,value:row.value,...(row.file?{file:true}:{})}));
 const keyName=/^[A-Z_][A-Z0-9_]{0,63}$/;
 const serverOf=()=>sandboxed?{kind,command:command.trim(),args:argLines.replace(/\r/g,'').split('\n').filter(line=>line!==''),keys:keysOf()}:{url:address,kind,token:kind==='header'?token:''};
 // Opened for an Agent (from its chat's "+", #2704), the form starts with that Agent ticked, as an App's page does.
 const [picks,setPicks]=useState<string[]>(()=>own.some(agent=>agent.id===askedFor)?[askedFor!]:own.filter(agent=>agent.main).map(agent=>agent.id));
 const [tools,setTools]=useState<string[]|null>(null); const [tested,setTested]=useState<{state:string,reason:string}|null>(null);
 const [failed,setFailed]=useState<{agent:string,reason:string}[]>([]);
 // Which press runs (#2701): only the pressed button says so.
 const [error,setError]=useState<string|Failure>(''); const [busy,setBusy]=useState<false|'test'|'add'>(false);
 const [following,setFollowing]=useState<{key:string,agent:string,name:string,paste:boolean}|null>(null);
 // The App of the name typed, when the name is taken (#2607): its page is where it is given to more Agents.
 const [taken,setTaken]=useState<string|null>(null);
 const nameOf=(id:string)=>item.agents.find(agent=>agent.id===id)?.name??'';
 const left=useRef<{key:string,agent:string,said:string}|null>(null);
 const addressPage=place.kind==='address';
 // An App to open is the page drawn again, at its own address; with none, this page is (#3063).
 const refreshApps=async(open?:string)=>{ await appsChanged(reader,{tests:true}); if(open) openApp(open); else if(addressPage) redraw.inPlace(); };
 // An App's own page, once the list holds it (#2696): the server just added, or the one whose name was taken. At
 // Settings' address the move reads the page again (#3063).
 const openApp=(key:string)=>{ if(place.kind==='address') redraw.to(settingsHref(place.slug,'apps',{app:key})); else place.open(key); };
 // The name as the Engine keys it (#2613): shown as it is typed, and a name with no English letter or digit is refused here.
 const key=serverKeyOf(name); const keyOk=appKey.test(key)&&key!=='own';
 // What a press produced is moved into view and focused (#2696): a refused field, the error, the tools a Test lists, or
 // each Agent's outcome of an Add (AddResultsPanel); never left below the list of Agents.
 // Kept as state, so the element is looked for in the draw that holds it, never in an earlier one still being committed.
 const [reveal,setReveal]=useState<{id:string,at:number}|null>(null);
 const show=(id:string)=>setReveal(now=>({id,at:(now?.at??0)+1}));
 useEffect(()=>{ if(!reveal) return; const shown=document.getElementById(reveal.id); if(!shown) return;
  shown.scrollIntoView?.({block:'nearest'}); shown.focus({preventScroll:true}); },[reveal]);
 const refuse=(said:string|Failure,field?:string)=>{ setError(said); show(field??'own-err'); };
 useEffect(()=>{ left.current=following?{key:following.key,agent:following.agent,said:say('signInCancelled',following.name)}:null; });
 // Closing the page under an OAuth sign-in cancels it and says so, as every app's page does.
 useEffect(()=>()=>{
  const gone=left.current; if(!gone) return;
  cancelLeft({company,agent:gone.agent,app:gone.key},gone.said);
 },[company]);
 useEffect(()=>{
  const agent=following?.agent, key=following?.key;
  if(!agent||!key) return;
  let stopped=false, timer:ReturnType<typeof setTimeout>|undefined; const until=Date.now()+pollFor, again=askedAgain();
  const poll=async()=>{
   const answer=await ask({company,agent,app:key,action:'poll'});
   if(stopped) return;
   const status=String(answer.body.status||'');
   if((again(answer.lost)||answer.ok&&status==='waiting')&&Date.now()<until) { timer=setTimeout(poll,pollEvery); return; }
   setFollowing(null);
   if(answer.ok&&status==='connected') {
    // Its one sign-in is every picked Agent's (#4449); the form finishes on the new App's own page (#2696).
    toast(say('ownAdded',following.name));
    await refreshApps(key);
   // A sign-in that did not finish has no Engine test answer to show: its own line, never a guessed reach (#947); a
   // failed request keeps the code its route answered, as every app's poll does.
   } else refuse(answer.ok?'signInFailed':`error.${String(answer.body.error||'appsFailed')}`);
  };
  timer=setTimeout(poll,pollEvery);
  return ()=>{ stopped=true; clearTimeout(timer); };
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[following,company]);
 const pick=(id:string)=>{ if(busy) return; setPicks(picks.includes(id)?picks.filter(other=>other!==id):[...picks,id]); };
 const submit=(action:'add'|'test')=>{
  if(busy) return;
  // A refused field is focused, so the form moves to it (#2696); the error under the form names it.
  if(!name.trim()) { refuse(sandboxed?'commandRequired':'ownRequired','own-name'); return; }
  if(sandboxed?!command.trim():!address.trim()) { refuse(sandboxed?'commandRequired':'ownRequired',sandboxed?'own-command':'own-url'); return; }
  if(!keyOk) { refuse('error.appsNameInvalid','own-name'); return; }
  if(kind==='header'&&!token.trim()) { refuse('tokenNeeded','own-token'); return; }
  if(sandboxed) {
   const rows=keysOf();
   if(rows.some(row=>!keyName.test(row.name)||row.value.length===0||row.value.includes('\u0000'))) { refuse('keyInvalid'); return; }
   if(new Set(rows.map(row=>row.name)).size!==rows.length) { refuse('keyDuplicate'); return; }
  }
  if(!picks.length) { refuse('pickOne',`own-pick-${own[0]?.id}`); return; }
  const popup=action==='add'&&kind==='oauth'?window.open('about:blank','_blank'):null;
  if(action==='add'&&kind==='oauth'&&!popup) { refuse('popupBlocked'); return; }
  void (async()=>{
   setBusy(action); setError(''); setTools(null); setTested(null); setFailed([]); setTaken(null); setResults(null);
   if(action==='test') {
    let shown:Record<string,unknown>|null=null; const unanswered:{agent:string,reason:string}[]=[];
    for(const agent of picks) {
     const answer=await askServer({company,agent,action,name,...serverOf()});
     if(!answer.ok) { setBusy(false); if(answer.body.error==='appsNameTaken'&&typeof answer.body.key==='string') setTaken(answer.body.key); refuse(`error.${String(answer.body.error||'appsFailed')}`); return; }
     if(answer.body.state!=='connected') unanswered.push({agent,reason:reasonIn(answer.body)});
     if(!shown||telling(answer.body)>telling(shown)) shown=answer.body;
    }
    setTools(Array.isArray(shown?.tools)?shown.tools as string[]:[]);
    // A connected Agent's tools stand beside the Agents that did not answer, one line and its reason each; with none
    // connected, the one line under the tools says it, and its own reason.
    setTested({state:String(shown?.state||''),reason:reasonIn(shown??{})});
    setFailed(shown?.state==='connected'?unanswered:[]);
    // The server answers, but its name is another App's (#2607): Add will be refused, and that App's page is offered.
    if(shown?.taken===true&&typeof shown.key==='string') { setTaken(shown.key); setError('error.appsNameTaken'); }
    show('own-tools-sec');
    setBusy(false); return;
   }
   if(kind==='oauth') {
    const agent=picks[0]!;
    const answer=await askServer({company,agent,...(picks.length>1?{agents:picks}:{}),action,name,...serverOf()});
    // Another Agent has it, signed in: its sign-in is these Agents' too, and no page of the vendor's follows.
    if(answer.ok&&answer.body.status==='connected') { popup?.close(); setToken(''); setBusy(false); toast(say('ownAdded',name.trim())); await refreshApps(String(answer.body.key||'')); return; }
    const url=answer.ok&&typeof answer.body.url==='string'?answer.body.url:null;
    if(!url) { popup?.close(); setBusy(false); if(answer.body.error==='appsNameTaken'&&typeof answer.body.key==='string') setTaken(answer.body.key); refuse(`error.${String(answer.body.error||'appsFailed')}`); return; }
    const added=String(answer.body.key||''); popup!.opener=null; popup!.location.href=url; setToken('');
    setFollowing({key:added,agent,name:name.trim()||added,paste:answer.body.paste===true}); setBusy(false); return;
   }
   // Every picked Agent is asked, whatever the one before answered (#2608): each ends with its own outcome. A refusal of
   // the request itself (a name in use, a token or command that can't be used) is the same for every Agent, so it stops
   // before any is changed; once one Agent has an outcome, a later one's failure is that Agent's own line.
   const outcomes:Outcome[]=[]; let addedKey='';
   for(const agent of picks) {
    const answer=await askServer({company,agent,action,name,...serverOf()});
    if(!answer.ok) {
     const code=String(answer.body.error||'appsFailed');
     if(!outcomes.length&&code!=='appsFailed'&&code!=='appsAgentNotOwn') {
      setBusy(false); if(code==='appsNameTaken'&&typeof answer.body.key==='string') setTaken(answer.body.key); refuse(`error.${code}`); return;
     }
     outcomes.push({agent,state:'failed',reason:''}); continue;
    }
    addedKey=String(answer.body.key||addedKey);
    // An Agent's server that is on though its Activity line was not written is added, never "not added" (#3042).
    const log=answer.body.log==='missing'||answer.body.log==='written'?answer.body.log:undefined;
    outcomes.push({agent,state:String(answer.body.state||''),reason:reasonIn(answer.body),...(log?{log}:{})});
   }
   // With every Agent's line "not added", the tool was added to none: the token stays for the next press (#5472).
   if(outcomes.some(one=>one.state!=='failed')) setToken('');
   setBusy(false);
   // The Apps are read again whenever an Agent's server was turned on, its line written or not (#3042).
   const changed=outcomes.some(one=>one.state!=='failed'&&one.state!=='had');
   // Every picked Agent has it, it answered and its line is written: the new App's own page opens, with the toast (#2696).
   const opens=addedKey&&changed&&outcomes.every(one=>(one.state==='connected'||one.state==='had')&&one.log!=='missing');
   // The outcomes are held above the form before the list is read again: a preset's card turns into the added server's
   // then, and its page shows them (#3042).
   if(!opens) setResults({of:item.key,list:outcomes,added:outcomes.some(one=>one.state!=='failed')?addedKey:''});
   if(changed) await refreshApps(opens?addedKey:undefined);
   if(opens) toast(say('ownAdded',name.trim()));
  })();
 };
 const errorKey=failureKey(error);
 return <>
  <header className="apps-head">
   <div className="sheet__top"><To place={place} step={{back:item.key}} stay={Boolean(busy)} className="circle-btn" id="apps-back" aria-label={say('back')}><SettingsIcon name="back"/></To>
    <h3 {...titled(place)} tabIndex={-1}>{title}</h3>{place.kind!=='sheet'&&<InfoTip about={preset?item.name:say('ownName')} id="apps-own-sub">{intro}</InfoTip>}<Close place={place}/></div>
   {place.kind==='sheet'&&<p className="apps-sub">{intro}</p>}
  </header>
  <div className="apps-body apps-detail">
   {preset&&<div className="app-hero"><AppTile app={item} size="lg"/><p>{item.can}</p></div>}
   {item.docs&&<Guide href={item.docs}>{named(say(preset?.keys?.length?'guideKey':'guideFirst'),item.name)}</Guide>}
   <div className="panel-card own-form">
    <label className="set-field"><span>{say('name')}</span><input id="own-name" type="text" autoComplete="off" placeholder={say('nameHint')} aria-invalid={(errorKey==='ownRequired'||errorKey==='commandRequired')&&!name.trim()||errorKey==='error.appsNameInvalid'&&!keyOk||errorKey==='error.appsNameTaken'||undefined} aria-describedby="own-key-hint own-err" value={name} onChange={event=>{ setName(event.target.value); setTaken(null); }}/>
     {name.trim()&&!(keyOk&&key===name.trim())&&<span className={keyOk?'set-hint':'set-err'} id="own-key-hint" dir="auto">{keyOk?named(say('ownKeyAs'),key):say('error.appsNameInvalid')}</span>}</label>
    <label className="set-field"><span>{say('kind')}</span><select id="own-kind" value={kind} onChange={event=>{ setKind(event.target.value as 'oauth'|'header'|'none'|'command'); setError(''); }}>
     <option value="oauth">{say('kindOauth')}</option><option value="header">{say('kindHeader')}</option><option value="none">{say('kindNone')}</option><option value="command">{say('kindCommand')}</option></select></label>
    {sandboxed?<>
     <label className="set-field"><span>{say('command')}</span><input id="own-command" type="text" dir={command?'ltr':undefined} autoComplete="off" spellCheck={false} placeholder={say('commandHint')} aria-invalid={errorKey==='commandRequired'&&!command.trim()||undefined} aria-describedby="own-err" value={command} onChange={event=>setCommand(event.target.value)}/></label>
     <label className="set-field"><span>{say('args')}</span><textarea id="own-args" dir={argLines?'ltr':undefined} rows={Math.max(3,argLines.split('\n').length)} autoComplete="off" spellCheck={false} aria-describedby="own-args-hint" value={argLines} onChange={event=>setArgLines(event.target.value)}/><span className="set-hint" id="own-args-hint">{say('argsNote')}</span></label>
     <div className="own-keys" role="group" aria-labelledby="own-keys-h">
      <span className="set-label" id="own-keys-h">{say('keys')}</span>
      {keyRows.map((row,at)=><div className="own-key" key={at}>
       <label className="set-field"><span>{say('keyName')}</span><input id={`own-key-name-${at}`} type="text" dir={row.name?'ltr':undefined} autoComplete="off" spellCheck={false} aria-label={`${say('keyName')} ${at+1}`} aria-describedby="own-keys-hint own-err" value={row.name} onChange={event=>setKeyRows(keyRows.map((other,index)=>index===at?{...other,name:event.target.value}:other))}/></label>
       <label className="set-field"><span>{say('keyValue')}</span><textarea id={`own-key-value-${at}`} rows={1} className="key-value" autoComplete="off" aria-label={`${say('keyValue')} ${at+1}`} aria-describedby="own-keys-hint own-err" value={row.value} onChange={event=>setKeyRows(keyRows.map((other,index)=>index===at?{...other,value:event.target.value}:other))}/></label>
       {/* "As a file" (#1022): the server gets the path of a file that holds the value, for one that wants a path. */}
       <span className="own-key__file"><button type="button" className="switch" role="switch" id={`own-key-file-${at}`} aria-checked={row.file} aria-label={`${say('keyAsFile')} ${at+1}`} aria-describedby={row.file?'own-keys-file-hint':undefined} onClick={()=>setKeyRows(keyRows.map((other,index)=>index===at?{...other,file:!other.file}:other))}/><label htmlFor={`own-key-file-${at}`}>{say('keyAsFile')}</label></span>
       <button type="button" className="link-btn own-key__remove" id={`own-key-remove-${at}`} aria-label={`${say('removeKey')} ${at+1}`} onClick={()=>setKeyRows(keyRows.filter((other,index)=>index!==at))}>{say('removeKey')}</button>
      </div>)}
      <div><button type="button" className="link-btn" id="own-key-add" onClick={()=>setKeyRows([...keyRows,{name:'',value:'',file:false}])}>{say('addKey')}</button></div>
      {keyRows.length>0&&<p className="set-hint" id="own-keys-hint">{say('kept')}</p>}
      {keyRows.some(row=>row.file)&&<p className="set-hint" id="own-keys-file-hint">{say('keyFileNote')}</p>}
     </div>
    </>:<label className="set-field"><span>{say('address')}</span><input id="own-url" type="url" inputMode="url" autoComplete="off" placeholder={say('addressHint')} aria-invalid={errorKey==='ownRequired'&&!address.trim()||undefined} aria-describedby="own-err" value={address} onChange={event=>setAddress(event.target.value)}/></label>}
    {kind==='header'&&<label className="set-field"><span>{say('token')}</span><input id="own-token" type="password" autoComplete="off" aria-invalid={errorKey==='tokenNeeded'||undefined} aria-describedby="own-token-hint own-err" value={token} onChange={event=>setToken(event.target.value)}/><span className="set-hint" id="own-token-hint">{say('kept')}</span></label>}
   </div>
   {owner&&<section className="apps-sec" aria-labelledby="own-pick-h"><h4 className="apps-sec__h" id="own-pick-h">{say('whoGets')} <span className="num muted">{picks.length}</span></h4>
    <div className="panel-card" role="group" aria-labelledby="own-pick-h">{own.map(agent=>{ const picked=picks.includes(agent.id);
     return <button key={agent.id} type="button" className="panel-row tm-pick" role="checkbox" id={`own-pick-${agent.id}`} aria-checked={picked} aria-disabled={Boolean(busy)||undefined} onClick={()=>pick(agent.id)}>
      {face(agent)}<span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi></span></span>
      <span className="tm-check" aria-hidden="true">{picked&&<ShellIcon name="check"/>}</span></button>; })}</div></section>}
   {following&&(following.paste?<AppSignInPaste key={following.key} hint={named(say('pasteWaiting'),following.name)} say={say} finish={finishSignIn(company,following.agent,following.key)}/>
    :<p className="set-hint" role="status">{say('waiting',following.name)}</p>)}
   {error===`error.${agentsOlder}`?<p className="set-hint" id="own-err" tabIndex={-1}><AgentsOlder company={company} onUpdated={()=>setError('')}/></p>:error&&<p className="set-err" role="alert" id="own-err" tabIndex={-1}>{say(errorKey,name.trim())}<Why said={failureReason(error)}/>
    {taken&&<>{' '}<button type="button" className="link-btn" id="own-taken-open" onClick={()=>openApp(taken)}>{named(say('takenOpen'),taken)}</button></>}</p>}
   {results&&<AddResultsPanel results={results} setResults={setResults} company={company} nameOf={nameOf} say={say} open={openApp}/>}
   {tools&&<section className="apps-sec" id="own-tools-sec" tabIndex={-1} aria-labelledby="own-tools-h"><h4 className="apps-sec__h" id="own-tools-h">{say('toolsListed')} <span className="num muted">{tools.length}</span></h4>
    <div className="panel-card">{tools.length?<ul className="own-tools">{tools.map(tool=><li key={tool}><code>{tool}</code></li>)}</ul>
     :<p className="panel-empty">{tested?.state==='connected'?say('toolsNone'):say('toolsFailed')}<Why said={tested?.reason??''}/></p>}
     {/* A server that runs and cannot reach the service it is for lists its tools all the same (#5145). */}
     {tools.length>0&&tested?.state!=='connected'&&<p className="set-err" id="own-test-unreached">{say('toolsUnreached')}<Why said={tested?.reason??''}/></p>}
     {/* Agents it did not answer for the same reason share one line (#4458). */}
     {[...new Set(failed.map(failure=>failure.reason))].map(reason=>{ const alike=failed.filter(failure=>failure.reason===reason);
      return <p key={reason} className="set-err" id={`own-test-fail-${alike[0].agent}`}>{named(say('testFailedFor'),alike.map(failure=>nameOf(failure.agent)).join(say('namesSep')))}<Why said={reason}/></p>; })}</div></section>}
  </div>
  <footer className="modal__foot modal__foot--end">
   <button type="button" className="btn btn--secondary" id="own-test" aria-disabled={Boolean(busy)||following!==null||undefined} onClick={()=>{ if(!busy&&!following) submit('test'); }}>{busy==='test'?say('testing'):say('test')}</button>
   <button type="button" className="btn btn--primary" id="own-add" aria-disabled={Boolean(busy)||following!==null||undefined} onClick={()=>{ if(!busy&&!following) submit('add'); }}>{busy==='add'?say('adding'):say('add')}</button>
  </footer>
 </>;
}
