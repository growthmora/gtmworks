'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { readOrder } from '@/lib/read-order';
import { useFocusNext, whileSaving } from '@/app/while-saving';
import '@/app/orchestration.css';

// The board's orchestration settings (spec #2118, #2163; ADR 0050 item 6): an Administrator opens them from the board's
// tools and reads and changes the Engine's own knobs — the orchestrator Agent, the default Agent, automatic breaking-up
// of new triage Tasks and promotion of a finished Task's children — and the descriptions the orchestrator reads for the
// Company's Agents, written by hand or by the Engine's own describer. Every choice is a Company Agent by name and face,
// never a profile name: the server turns an Agent's id into the Engine's profile (lib/company-orchestration.mjs), and no
// answer here holds one. A change is saved as it is made and its row is in the Activity log under the Administrator's
// name; the screen says so when it is saved, and when the log could not keep it.
// The reads and the changes follow the store ADR's order (docs/adr/0055-one-conversation-store-…, point 5; lib/read-order.ts):
// each read takes its number when it is asked for, and a change is a cut that fences every read asked before it, whose
// answer, from before the change, is dropped (#2474, #2984). A change whose write failed is not confirmed until a read
// succeeds: the Engine may hold it or not, so its control draws neither value and says it cannot be trusted (#2984).
type Agent={id:string,name:string,main:boolean,description:string,descriptionAuto:boolean};
type Settings={orchestrator:string,defaultAssignee:string,autoDecompose:boolean,autoPromoteChildren:boolean,orchestratorUses:string|null,defaultAssigneeUses:string|null};
type Data={settings:Settings,agents:Agent[]};
// The value of a choice that is not confirmed: no Agent's id, so nothing is drawn as chosen.
const unconfirmedValue='unconfirmed';
type Setting='orchestrator'|'defaultAssignee'|'autoDecompose'|'autoPromoteChildren';

export default function BoardOrchestration({company,onClose}:{company:string,onClose:()=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null);
 const [data,setData]=useState<Data|null>(null); const [failed,setFailed]=useState('');
 const [notice,setNotice]=useState<{ok:boolean,text:string}|null>(null);
 // The one write open now: the settings, or one Agent's description saved or generated.
 const [busy,setBusy]=useState(''); const focusNext=useFocusNext();
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 const [version,setVersion]=useState(0);
 // The order of the dialog's reads. A read that was on its way when a change began answers from before it, so it is
 // dropped: the read every change ends with draws it instead (#2474). Drawn, it would put back the tick a person had just
 // taken off.
 const [order]=useState(readOrder);
 // The settings a write was refused or lost for, until a read succeeds: drawn as not confirmed (#2984).
 const [unsure,setUnsure]=useState<ReadonlySet<Setting>>(()=>new Set());
 // Each Agent's description as the Engine was last known to hold it: by the last read drawn, or by a save or describe's
 // answer, since the read after that change can be dropped by the next one.
 const drawn=useRef<Record<string,string>>({});
 const engineHolds=(agent:string,description:string)=>{ drawn.current={...drawn.current,[agent]:description}; setDrafts(now=>({...now,[agent]:description})); };
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 // The settings and the roster are read each time the dialog opens and after each change. A read is not awaited before
 // the dialog draws: it says it is reading meanwhile.
 // A failed read says nothing of the settings: it draws nothing, and what is not confirmed stays so.
 useEffect(()=>order.ask(signal=>fetch(`/api/board/orchestration?company=${encodeURIComponent(company)}`,{cache:'no-store',signal})
   .then(async response=>response.ok?await response.json() as Data:null).then(body=>body?.settings&&Array.isArray(body.agents)?body:null),
   body=>{
    setFailed(''); setUnsure(new Set()); setData(body);
    // An Agent's field takes the description read while the person has not written in it: the first time it is drawn,
    // and when the Engine's description changed under it, as a describe whose answer was lost does (#2474). A field the
    // person is writing in keeps what they wrote.
    const before=drawn.current; drawn.current=Object.fromEntries(body.agents.map(agent=>[agent.id,agent.description]));
    setDrafts(now=>{ const next={...now}; for(const agent of body.agents) if(!(agent.id in next)||next[agent.id]===before[agent.id]) next[agent.id]=agent.description; return next; });
   },{failed:()=>setFailed(t('orchestrationLoadFailed'))}),[company,version,t,order]);
 const reload=()=>setVersion(now=>now+1);
 // A change begins: none while another is open, and every one ends in a read (saved, or reload where it failed).
 const begin=(kind:string)=>{ if(busy) return false; order.fence(); setBusy(kind); setNotice(null); return true; };
 const answer=async(response:Response|null)=>{
  const body=await response?.json().catch(()=>null) as {error?:unknown,logged?:unknown,described?:unknown,description?:unknown,reason?:unknown,saved?:{description?:unknown}}|null;
  return {ok:!!response?.ok,body};
 };
 const saved=(logged:unknown)=>{
  setBusy(''); setNotice(logged===false?{ok:false,text:t('orchestrationNotLogged')}:{ok:true,text:t('orchestrationSaved')}); reload();
 };
 const save=async(change:Record<string,string|boolean>)=>{
  if(!begin('settings')) return;
  // The choice is drawn at once; the Engine's answer is read back after it (and puts it back when it refused). A write
  // that fails leaves the setting not confirmed until a read says what the Engine holds.
  const changed=Object.keys(change) as Setting[];
  setUnsure(now=>new Set([...now].filter(one=>!changed.includes(one))));
  setData(now=>now?{...now,settings:{...now.settings,...typeof change.orchestrator==='string'?{orchestrator:change.orchestrator}:{},
   ...typeof change.defaultAssignee==='string'?{defaultAssignee:change.defaultAssignee}:{},
   ...typeof change.autoDecompose==='boolean'?{autoDecompose:change.autoDecompose}:{},
   ...typeof change.autoPromoteChildren==='boolean'?{autoPromoteChildren:change.autoPromoteChildren}:{}}}:now);
  const response=await fetch('/api/board/orchestration',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,change})}).catch(()=>null);
  const result=await answer(response);
  if(result.ok) return saved(result.body?.logged);
  setUnsure(now=>new Set([...now,...changed]));
  setBusy(''); reload(); setNotice({ok:false,text:t('orchestrationSaveFailed')});
 };
 const saveDescription=async(agent:Agent)=>{
  if(!begin(`save:${agent.id}`)) return;
  const response=await fetch('/api/board/orchestration/description',{method:'PATCH',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({company,agent:agent.id,description:drafts[agent.id]??''})}).catch(()=>null);
  const result=await answer(response);
  if(result.ok) {
   const kept=result.body?.saved?.description;
   if(typeof kept==='string') engineHolds(agent.id,kept);
   // Its Save leaves with the change it saved: the keyboard goes to the words it was for.
   focusNext(()=>document.getElementById(`orch-save-${agent.id}`)?null:document.getElementById(`orch-text-${agent.id}`));
   return saved(result.body?.logged);
  }
  setBusy(''); reload(); setNotice({ok:false,text:t('orchestrationSaveFailed')});
 };
 const describe=async(agent:Agent)=>{
  if(!begin(`auto:${agent.id}`)) return;
  const response=await fetch('/api/board/orchestration/description',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({company,agent:agent.id,overwrite:true})}).catch(()=>null);
  const result=await answer(response);
  if(result.ok&&result.body?.described===true) {
   if(typeof result.body.description==='string') engineHolds(agent.id,result.body.description);
   return saved(result.body?.logged);
  }
  setBusy(''); reload();
  const reason=typeof result.body?.reason==='string'&&result.body.reason?result.body.reason:t('tryAgain');
  setNotice({ok:false,text:t('orchestrationDescribeFailed',reason)});
 };
 const close=()=>box.current?.close();
 const nameOf=(id:string|null)=>id?data?.agents.find(agent=>agent.id===id)?.name??null:null;
 return <dialog ref={box} className="gw modal orch-dlg" aria-labelledby="orch-title" onClose={onClose}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="orch-title">{t('orchestration')}</h2></div>
    <button type="button" className="circle-btn" data-close aria-label={t('close')} title={t('close')} onClick={close}><ShellIcon name="x"/></button></header>
   <div className="modal__body">
    {!data&&!failed&&<p role="status" className="orch-loading">{t('orchestrationLoading')}</p>}
    {failed&&<p role="alert" className="set-err">{failed}</p>}
    {failed&&<button type="button" className="btn btn--secondary btn--sm" disabled={!!busy} onClick={reload}>{t('orchestrationReadAgain')}</button>}
    {data&&<>
     <div className="orch-section">
      <AgentChoice id="orch-orchestrator" label={t('orchestrationOrchestrator')} value={data.settings.orchestrator} unsure={unsure.has('orchestrator')} agents={data.agents}
       resolved={nameOf(data.settings.orchestratorUses)} waiting={!!busy} onChange={value=>void save({orchestrator:value})}/>
      <AgentChoice id="orch-default" label={t('orchestrationDefaultAgent')} value={data.settings.defaultAssignee} unsure={unsure.has('defaultAssignee')} agents={data.agents}
       resolved={nameOf(data.settings.defaultAssigneeUses)} waiting={!!busy} onChange={value=>void save({defaultAssignee:value})}/>
      <SettingCheck label={t('orchestrationAutoDecompose')} checked={data.settings.autoDecompose} unsure={unsure.has('autoDecompose')} waiting={!!busy} onChange={on=>void save({autoDecompose:on})}/>
      <SettingCheck label={t('orchestrationAutoPromote')} checked={data.settings.autoPromoteChildren} unsure={unsure.has('autoPromoteChildren')} waiting={!!busy} onChange={on=>void save({autoPromoteChildren:on})}/>
     </div>
     <section className="orch-section" aria-labelledby="orch-roster">
      <h3 className="orch-heading" id="orch-roster">{t('orchestrationRoster')}</h3>
      {!data.agents.length?<p className="orch-hint">{t('orchestrationNoAgents')}</p>
       :<ul className="orch-roster">{data.agents.map(agent=><li key={agent.id} className="orch-agent">
        <span className="orch-agent__face" aria-hidden="true"><AgentFace agent={agent.id} size={28}/></span>
        <span className="orch-agent__who"><bdi>{agent.name}</bdi>
         {agent.main&&<span className="orch-tag">{t('mainAgent')}</span>}
         {agent.descriptionAuto&&agent.description&&<span className="orch-tag orch-tag--auto">{t('orchestrationAutoReview')}</span>}</span>
        <input className="set-input orch-agent__text" type="text" dir="auto" maxLength={2000} value={drafts[agent.id]??''}
         aria-label={t('orchestrationDescriptionOf',agent.name)} placeholder={t('orchestrationNoDescription')} readOnly={!!busy} id={`orch-text-${agent.id}`}
         onChange={event=>setDrafts(now=>({...now,[agent.id]:event.target.value}))}/>
        <span className="orch-agent__acts">
         {(busy===`save:${agent.id}`||(drafts[agent.id]??'')!==agent.description)&&<button type="button" className="btn btn--secondary btn--sm" id={`orch-save-${agent.id}`} {...whileSaving(!!busy)} onClick={()=>void saveDescription(agent)}>
          {busy===`save:${agent.id}`?t('orchestrationSaving'):t('orchestrationSave')}</button>}
         <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(!!busy)} onClick={()=>void describe(agent)}>
          {busy===`auto:${agent.id}`?t('orchestrationGenerating'):t('orchestrationGenerate')}</button>
        </span>
       </li>)}</ul>}
     </section>
    </>}
    {notice&&<p className={notice.ok?'orch-note':'set-err'} role={notice.ok?'status':'alert'}>{notice.text}</p>}
   </div>
   <footer className="modal__foot modal__foot--end"><button type="button" className="btn btn--secondary" onClick={close}>{t('close')}</button></footer>
  </div>
 </dialog>;
}

/** One switch of the orchestration mode. Not confirmed, it is mixed, neither on nor off, and says it cannot be trusted
 * until a read succeeds (#2984). */
function SettingCheck({label,checked,unsure,waiting,onChange}:{label:string,checked:boolean,unsure:boolean,waiting:boolean,onChange:(on:boolean)=>void}) {
 const {t}=useI18n(); const id=useId(); const box=useRef<HTMLInputElement>(null);
 useEffect(()=>{ if(box.current) box.current.indeterminate=unsure; },[unsure]);
 return <>
  <label className="orch-check"><input ref={box} type="checkbox" checked={!unsure&&checked} {...whileSaving(waiting)} aria-describedby={unsure?id:undefined} onChange={event=>{ if(!waiting) onChange(event.target.checked); }}/>
   <span>{label}</span></label>
  {unsure&&<p className="set-err" id={id}>{t('orchestrationUnconfirmed')}</p>}
 </>;
}

/** One Agent choice: the Engine's own choice, with the Agent it takes now, or one of the Company's Agents. An Agent chosen
 * that the Engine does not use now is said under it. Not confirmed, no choice is drawn as chosen, and it says it cannot
 * be trusted until a read succeeds (#2984). */
function AgentChoice({id,label,value:held,unsure,agents,resolved,waiting,onChange}:{id:string,label:string,value:string,unsure:boolean,agents:Agent[],resolved:string|null,waiting:boolean,onChange:(value:string)=>void}) {
 const {t}=useI18n(); const chosen=agents.find(agent=>agent.id===held);
 const said=unsure?t('orchestrationUnconfirmed'):chosen&&resolved&&resolved!==chosen.name?t('orchestrationUses',resolved):'';
 return <div className="orch-choice">
  <label className="orch-legend" htmlFor={id}>{label}</label>
  <select className="set-input" id={id} value={unsure?unconfirmedValue:held} {...whileSaving(waiting)} aria-describedby={said?`${id}-said`:undefined} onChange={event=>{ if(!waiting) onChange(event.target.value); }}>
   {unsure&&<option value={unconfirmedValue} disabled/>}
   <option value="">{!held&&!unsure&&resolved?t('orchestrationEngineChoiceNow',resolved):t('orchestrationEngineChoice')}</option>
   {agents.map(agent=><option key={agent.id} value={agent.id}>{agent.name}</option>)}
   {held==='engine'&&<option value="engine" disabled>{t('orchestrationEngineOwn')}</option>}
  </select>
  {said&&<p className={unsure?'set-err':'orch-hint'} id={`${id}-said`}>{said}</p>}
 </div>;
}
