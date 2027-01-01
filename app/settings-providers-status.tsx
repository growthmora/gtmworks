'use client';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { AgentFace } from '@/components/agent-face';
import type { Answering } from '@/lib/agents-answering.mjs';
import { ReaderLine, useZone } from './agent-made';
import { clockOf, textOf, type Said } from './settings-accounts';
import { fallbackErrorKey, useFallbackApply, type AgentModels } from './settings-models';
import { useFocusNext, whileSaving } from './while-saving';

// Settings › Providers opens on whether the Agents can answer (#2705), from the Engine's own state (lib/agents-answering.mjs):
// a heading with a coloured mark, the reason in one line, the one press that brings them back, and the Agents the heading
// does not speak for (#4465): each state once, with the faces of the Agents in it, the stopped ones first. All answer: when it was last checked, and Check now. Some only on the Fallback
// model: how many, on which model, until when, and letting them wait without it. Some stopped: why (a limit and when it
// is back, an account switched off, signed out or removed), continuing them on a working model until it is back (the Fallback
// model, with Undo) and opening that account. Not sure: when the last answer came, and Try again. Only an Administrator
// changes the Fallback model; every Member reads the rest. Still being checked (#4660: a key's quota on its first read): the heading
// says so with no press, and what is already known of an Agent is said under it. An Agent with no model yet (a fresh install) is stopped for want
// of one, and an Administrator with no account yet is offered Add an account.

// A model by its own name, never the Engine's provider/model id (#2700).
const modelText=(value:string|null)=>{ if(!value) return ''; const at=value.indexOf('/'); return at>=0?value.slice(at+1):value; };

export function AgentsStatus({company,owner,answering,unread,agents,readAt,providerName,keyed,checkedAt,check,openAccount,addAccount}:{company:string,owner:boolean,answering:Answering|null,unread:boolean,
 agents:AgentModels[],readAt:number,providerName:(provider:string|null)=>string,keyed:(provider:string|null)=>boolean,checkedAt:number,check:()=>void,openAccount:(provider:string)=>void,addAccount:(()=>void)|null}) {
 const {t}=useI18n(); const zone=useZone();
 // Continue, Let them wait, Check now and Try again keep the focus while they run, and the button that takes their place
 // has it once it is drawn (#3518).
 const focusNext=useFocusNext();
 // Waited for until the pressed button has left: a draw that still holds it takes nothing.
 const keep=(pressed:Element)=>focusNext(()=>pressed.isConnected?null:document.querySelector<HTMLElement>('#md-status .pvs-actions button:not([data-saving])'));
 const choose=(pressed:Element,model:string|null)=>{ if(fallback.applying) return; keep(pressed); void fallback.choose(model,{restore:fallback.restorable}); };
 // The Fallback model, applied to every Agent at once with Undo (app/company-apply.tsx); the Models row reads the same
 // held values, so both show the new one.
 const fallback=useFallbackApply(company,agents,readAt);
 if(!answering) return <section className="dp-sec pvs" id="md-status" aria-labelledby="md-status-h">
  <div className="panel-card pvs-card" data-state={unread?'unknown':'reading'}><h3 className="pvs-head" id="md-status-h"><span className="pvs-mark pvs-mark--unknown" aria-hidden="true"/>
   <span>{unread?t('settingsStatusUnsure',t('settingsStatusTheAgents')):t('settingsStatusReading')}</span></h3>
   {/* The Agents and their models could not be read, with nothing kept: not sure, and Try again. */}
   {unread&&<><p className="pvs-line" id="md-status-line">{t('settingsModelsUnread')}</p>
    <div className="pvs-actions"><button type="button" className="btn btn--secondary" id="md-status-retry" onClick={event=>{ keep(event.currentTarget); check(); }}>{t('settingsStatusRetry')}</button></div></>}
  </div>
 </section>;
 const provider=providerName(answering.provider);
 const everyone=answering.agents.length===answering.unsure.length;
 const head=answering.state==='stopped'?t(...counted('settingsStatusStopped',answering.count))
  :answering.state==='unknown'?t('settingsStatusUnsure',everyone?t('settingsStatusTheAgents'):answering.unsure.join(t('settingsStatusAnd')))
  :t(answering.state==='reading'?'settingsStatusReading':'settingsStatusAll');
 const reasonLine=(time:string)=>answering.reason==='none'?t('settingsStatusNoModel'):answering.reason==='off'?t('settingsStatusOff',provider):answering.reason==='removed'?t('settingsStatusRemoved',provider):answering.reason==='signedOut'?t('settingsStatusSignedOut',provider)
  :t(`settingsStatus${keyed(answering.provider)?'Key':''}${answering.until?'LimitUntil':'Limit'}`,provider,time);
 // The line under the heading: its words around the time it names, if any (ReaderLine).
 const line:Said|null=answering.state==='stopped'?{at:answering.until,words:time=>answering.reason!=='none'&&answering.noFallback?`${reasonLine(time)} ${t('settingsStatusNoFallback')}`:reasonLine(time)}
  :answering.state==='fallback'?{at:answering.until,words:time=>t(...counted(answering.until?'settingsStatusOnFallbackUntil':'settingsStatusOnFallback',answering.count,String(answering.count),modelText(answering.fallback),provider,time))}
  :checkedAt&&answering.state!=='reading'?{at:checkedAt,words:time=>t(answering.state==='unknown'?'settingsStatusLastAnswer':'settingsStatusLastCheck',time)}:null;
 const suggestion=answering.suggestion;
 // The Agents that answer are said by the heading, and so are the unsure ones it names and the ones it says are being checked; the rest are gathered by their
 // state, which is said once for all of them. One state every Agent shares is the heading's own, so no Agent is listed.
 const stateOf=(row:Answering['agents'][number]):Said=>row.state==='stopped'&&row.model&&row.until?{at:row.until,words:time=>t('settingsStatusAgentStoppedUntil',time)}
  :{at:null,words:()=>row.state==='fallback'?t('settingsStatusAgentForNow',modelText(row.model)):row.state==='unsure'?t('settingsStatusAgentUnsure'):row.state==='reading'?t('settingsPartReading')
   :t(row.model?'settingsStatusAgentStopped':'settingsStatusAgentNoModel')};
 const said=(row:Answering['agents'][number])=>textOf(stateOf(row),zone);
 const apart=answering.agents.filter(row=>row.state!=='answering'&&!(answering.state==='unknown'&&row.state==='unsure')&&!(answering.state==='reading'&&row.state==='reading'));
 const states=[...new Set(apart.map(said))].map(text=>({text,rows:apart.filter(row=>said(row)===text)}));
 const listed=states.length===1&&apart.length===answering.agents.length&&apart.length>1?[]:states;
 return <section className="dp-sec pvs" id="md-status" aria-labelledby="md-status-h">
  <div className="panel-card pvs-card" data-state={answering.state}>
   <h3 className="pvs-head" id="md-status-h"><span className={`pvs-mark pvs-mark--${answering.state==='reading'?'unknown':answering.state}`} aria-hidden="true"/><span>{head}</span></h3>
   {line&&<p className="pvs-line" id="md-status-line"><ReaderLine {...line} format={clockOf}/></p>}
   <div className="pvs-actions">
    {answering.state==='stopped'&&answering.reason!=='none'&&owner&&suggestion&&<button type="button" className="btn btn--primary" id="md-status-continue" {...whileSaving(fallback.applying)}
     onClick={event=>choose(event.currentTarget,`${suggestion.provider}/${suggestion.model}`)}>{t('settingsStatusContinue',suggestion.model)}</button>}
    {answering.state==='stopped'&&answering.provider&&<button type="button" className="btn btn--secondary" id="md-status-open" onClick={()=>openAccount(answering.provider!)}>
     {t(answering.reason==='removed'?'settingsStatusAddAccount':'settingsStatusOpen',provider)}</button>}
    {answering.state==='stopped'&&answering.reason==='none'&&addAccount&&<button type="button" className="btn btn--primary" id="md-status-add" onClick={addAccount}>{t('providersAdd')}</button>}
    {answering.state==='fallback'&&owner&&<button type="button" className="btn btn--secondary" id="md-status-wait" {...whileSaving(fallback.applying)}
     onClick={event=>choose(event.currentTarget,null)}>{t('settingsStatusWait')}</button>}
    {answering.state==='all'&&<button type="button" className="btn btn--secondary" id="md-status-check" onClick={event=>{ keep(event.currentTarget); check(); }}>{t('settingsStatusCheck')}</button>}
    {answering.state==='unknown'&&<button type="button" className="btn btn--secondary" id="md-status-retry" onClick={event=>{ keep(event.currentTarget); check(); }}>{t('settingsStatusRetry')}</button>}
   </div>
   {fallback.error&&<p className="set-err" role="alert">{t(fallbackErrorKey(fallback.error))}</p>}
   {/* Continue, Let them wait or Undo that reached some Agents only: the others are named, and Continue tries them again. */}
   {fallback.missed.length+fallback.missing.length>0&&<p className="set-err" role="alert" id="md-status-missed">{t('settingsApplyNotWritten',[...fallback.missed,...fallback.missing].join(', '))}</p>}
   {listed.length>0&&<ul className="pvs-states" aria-label={t('settingsStatusAgents')}>{listed.map(({text,rows})=><li key={text} data-state={rows[0].state}>
    <span className="pvs-state"><span className={`pvs-dot pvs-dot--${rows[0].state==='reading'?'unsure':rows[0].state}`} aria-hidden="true"/><ReaderLine {...stateOf(rows[0])} format={clockOf}/></span>
    <ul className="pvs-agents">{rows.map(row=><li className="pvs-agent" key={row.id} id={`md-status-${row.id}`} data-state={row.state}><AgentFace agent={row.id} name={row.name} size={20}/><span className="pvs-agent__name"><bdi>{row.name}</bdi></span></li>)}</ul>
   </li>)}</ul>}
  </div>
 </section>;
}
