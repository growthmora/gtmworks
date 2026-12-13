'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { readOrder } from '@/lib/read-order';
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
type Setting='orchestrator'|'defaultAssignee'|'autoDecompose'|'autoPromoteChildren';

export default function BoardOrchestration({company,onClose}:{company:string,onClose:()=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null);
 const [data,setData]=useState<Data|null>(null); const [failed,setFailed]=useState('');
 const [notice,setNotice]=useState<{ok:boolean,text:string}|null>(null);
 // The one write open now: the settings, or one Agent's description saved or generated.
 const [busy,setBusy]=useState('');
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
 useEffect(()=>{
  let live=true; const asked=order.next();
  void fetch(`/api/board/orchestration?company=${encodeURIComponent(company)}`,{cache:'no-store'})
   .then(async response=>response.ok?await response.json() as Data:null,()=>null)
   .then(body=>{
    if(!live||order.older(asked)) return;
    // A failed read says nothing of the settings: it draws nothing, and what is not confirmed stays so.
    if(!body||!body.settings||!Array.isArray(body.agents)) { setFailed(t('orchestrationLoadFailed')); return; }
    order.draw(asked); setFailed(''); setUnsure(new Set()); setData(body);
    // An Agent's field takes the description read while the person has not written in it: the first time it is drawn,
    // and when the Engine's description changed under it, as a describe whose answer was lost does (#2474). A field the
    // person is writing in keeps what they wrote.
    const before=drawn.current; drawn.current=Object.fromEntries(body.agents.map(agent=>[agent.id,agent.description]));
    setDrafts(now=>{ const next={...now}; for(const agent of body.agents) if(!(agent.id in next)||next[agent.id]===before[agent.id]) next[agent.id]=agent.description; return next; });
   });
  return ()=>{ live=false; };
 },[company,version,t,order]);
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
    <p className="orch-lead">{t('orchestrationLead')}</p>
    {!data&&!failed&&<p role="status" className="orch-loading">{t('orchestrationLoading')}</p>}
    {failed&&<p role="alert" className="set-err">{failed}</p>}
    {failed&&<button type="button" className="btn btn--secondary btn--sm" disabled={!!busy} onClick={reload}>{t('orchestrationReadAgain')}</button>}
    {data&&<>
     <section className="orch-section" aria-labelledby="orch-agents">
      <h3 className="orch-heading" id="orch-agents">{t('orchestrationAgents')}</h3>
      <AgentChoice name="orchestrator" label={t('orchestrationOrchestrator')} hint={t('orchestrationOrchestratorHint')} none={t('orchestrationNoOverride')}
       value={data.settings.orchestrator} unsure={unsure.has('orchestrator')} agents={data.agents} resolved={nameOf(data.settings.orchestratorUses)} disabled={!!busy} onChange={value=>void save({orchestrator:value})}/>
      <AgentChoice name="defaultAgent" label={t('orchestrationDefaultAgent')} hint={t('orchestrationDefaultAgentHint')} none={t('orchestrationNoOverride')}
       value={data.settings.defaultAssignee} unsure={unsure.has('defaultAssignee')} agents={data.agents} resolved={nameOf(data.settings.defaultAssigneeUses)} disabled={!!busy} onChange={value=>void save({defaultAssignee:value})}/>
     </section>
     <section className="orch-section" aria-labelledby="orch-mode">
      <h3 className="orch-heading" id="orch-mode">{t('orchestrationMode')}</h3>
      <SettingCheck label={t('orchestrationAutoDecompose')} checked={data.settings.autoDecompose} unsure={unsure.has('autoDecompose')} disabled={!!busy}
       hint={t(data.settings.autoDecompose?'orchestrationAutoDecomposeOn':'orchestrationAutoDecomposeOff')} onChange={on=>void save({autoDecompose:on})}/>
      <SettingCheck label={t('orchestrationAutoPromote')} checked={data.settings.autoPromoteChildren} unsure={unsure.has('autoPromoteChildren')} disabled={!!busy}
       hint={t(data.settings.autoPromoteChildren?'orchestrationAutoPromoteOn':'orchestrationAutoPromoteOff')} onChange={on=>void save({autoPromoteChildren:on})}/>
     </section>
     <section className="orch-section" aria-labelledby="orch-roster">
      <h3 className="orch-heading" id="orch-roster">{t('orchestrationRoster')}</h3>
      <p className="orch-hint">{t('orchestrationRosterHint')}</p>
      {!data.agents.length?<p className="orch-hint">{t('orchestrationNoAgents')}</p>
       :<ul className="orch-roster">{data.agents.map(agent=><li key={agent.id} className="orch-agent">
        <span className="orch-agent__face" aria-hidden="true"><AgentFace agent={agent.id} size={28}/></span>
        <span className="orch-agent__who"><bdi>{agent.name}</bdi>
         {agent.main&&<span className="orch-tag">{t('mainAgent')}</span>}
         {agent.descriptionAuto&&agent.description&&<span className="orch-tag orch-tag--auto">{t('orchestrationAutoReview')}</span>}
         {!agent.description&&<span className="orch-tag orch-tag--auto">{t('orchestrationNoDescription')}</span>}</span>
        <input className="set-input orch-agent__text" type="text" dir="auto" maxLength={2000} value={drafts[agent.id]??''}
         aria-label={t('orchestrationDescriptionOf',agent.name)} placeholder={t('orchestrationDescriptionPlaceholder')} disabled={!!busy}
         onChange={event=>setDrafts(now=>({...now,[agent.id]:event.target.value}))}/>
        <span className="orch-agent__acts">
         <button type="button" className="btn btn--secondary btn--sm" disabled={!!busy||(drafts[agent.id]??'')===agent.description} onClick={()=>void saveDescription(agent)}>
          {busy===`save:${agent.id}`?t('orchestrationSaving'):t('orchestrationSave')}</button>
         <button type="button" className="btn btn--secondary btn--sm" disabled={!!busy} title={t('orchestrationDescribeTitle')} onClick={()=>void describe(agent)}>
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

/** One switch of the orchestration mode, with what it does now. Not confirmed, it is mixed, neither on nor off, and says
 * it cannot be trusted until a read succeeds (#2984). */
function SettingCheck({label,checked,unsure,hint,disabled,onChange}:{label:string,checked:boolean,unsure:boolean,hint:string,disabled:boolean,onChange:(on:boolean)=>void}) {
 const {t}=useI18n(); const id=useId(); const box=useRef<HTMLInputElement>(null);
 useEffect(()=>{ if(box.current) box.current.indeterminate=unsure; },[unsure]);
 return <>
  <label className="orch-check"><input ref={box} type="checkbox" checked={!unsure&&checked} disabled={disabled} aria-describedby={id} onChange={event=>onChange(event.target.checked)}/>
   <span>{label}</span></label>
  <p className={unsure?'orch-hint set-err':'orch-hint'} id={id}>{unsure?t('orchestrationUnconfirmed'):hint}</p>
 </>;
}

/** One Agent choice: the Company's Agents by name and face, and none. The Agent the Engine would use now is said beside it.
 * Not confirmed, no choice is drawn as chosen, and it says it cannot be trusted until a read succeeds (#2984). */
function AgentChoice({name,label,hint,none,value:held,unsure,agents,resolved,disabled,onChange}:{name:string,label:string,hint:string,none:string,value:string,unsure:boolean,agents:Agent[],resolved:string|null,disabled:boolean,onChange:(value:string)=>void}) {
 const {t}=useI18n(); const id=useId(); const value=unsure?null:held;
 return <fieldset className="orch-choice-set" disabled={disabled} aria-describedby={id}>
  <legend className="orch-legend">{label}</legend>
  <p className="orch-hint" id={id}>{hint}</p>
  <div className="orch-choices">
   <label className="orch-choice"><input type="radio" name={name} value="" checked={value===''} onChange={()=>onChange('')}/><span>{none}</span></label>
   {agents.map(agent=><label className="orch-choice" key={agent.id}>
    <input type="radio" name={name} value={agent.id} checked={value===agent.id} onChange={()=>onChange(agent.id)}/>
    <span className="orch-choice__face" aria-hidden="true"><AgentFace agent={agent.id} size={24}/></span><bdi>{agent.name}</bdi>
    {agent.main&&<span className="orch-tag">{t('mainAgent')}</span>}</label>)}
   {value==='engine'&&<label className="orch-choice"><input type="radio" name={name} value="engine" checked readOnly/><span>{t('orchestrationEngineOwn')}</span></label>}
  </div>
  {unsure?<p className="orch-resolved set-err">{t('orchestrationUnconfirmed')}</p>:<p className="orch-resolved">{resolved?t('orchestrationUses',resolved):t('orchestrationUsesEngine')}</p>}
 </fieldset>;
}
