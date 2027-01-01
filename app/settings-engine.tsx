'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { SettingsIcon } from './settings-icons';
import { FactRow } from './settings-page-parts';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// Settings › Engine logs and system (#3707 closing slice; design-reference-layout/app/settings-engine.js "Engine logs and
// system"): the install owner reads the Engine's logs, runs its doctor, security audit and prompt-size actions, sees its
// host stats and configured hooks, and opens the Engine's own dashboard. Every read and action is the Engine's own
// management route (app/api/engine-ops), and hooks are read-only because a shell hook runs on the Engine's own machine
// (ADR 0018). Only the install owner who is an Administrator opens this section.
type System={version:string|null,os:string|null,arch:string|null,hostname:string|null,cpuCount:number|null,cpuPercent:number|null,
 memory:{total:number|null,used:number|null,percent:number|null}|null,disk:{total:number|null,used:number|null,free:number|null,percent:number|null}|null,uptimeSeconds:number|null};
type Hook={event:string,command:string,matcher:string|null,timeout:number|null,allowed:boolean,executable:boolean};
type LogEntry={timestamp:string|null,level:'info'|'warning'|'error',source:string,message:string,raw:string};
const files=['agent','gateway','errors','mcp'] as const;
const size=(bytes:number|null)=>bytes===null?'—':bytes>=1073741824?`${(bytes/1073741824).toFixed(1).replace(/\.0$/,'')} GB`:`${Math.round(bytes/1048576)} MB`;

async function getOps(company:string,what:string,extra:Record<string,string>={}){
 const response=await fetch(`/api/engine-ops?${new URLSearchParams({company,what,...extra})}`,{cache:'no-store'});
 const body=await response.json().catch(()=>({})) as {lines?:string[],entries?:LogEntry[],system?:System,hooks?:Hook[],error?:string};
 return response.ok?{ok:true as const,body}:{ok:false as const,error:body.error??'engineOpsFailed'};
}
const uptime=(seconds:number|null)=>{ if(seconds===null) return '—'; const days=Math.floor(seconds/86400), hours=Math.floor(seconds%86400/3600), minutes=Math.floor(seconds%3600/60);
 return days?`${days} d ${hours} h`:hours?`${hours} h ${minutes} m`:`${minutes} m`; };

export default function EngineLogs({slug,company}:{slug:string;company:string}) {
 const {t}=useI18n();
 const [level,setLevel]=useState<'all'|'warning'|'error'>('all');
 const [file,setFile]=useState<typeof files[number]>('agent');
 const [logs,setLogs]=useState<{state:'reading'|'found'|'failed';entries:LogEntry[]}>({state:'reading',entries:[]});
 const [system,setSystem]=useState<{state:'reading'|'found'|'failed';value:System|null}>({state:'reading',value:null});
 const [hooks,setHooks]=useState<{state:'reading'|'found'|'failed';value:Hook[]}>({state:'reading',value:[]});
 const [logReads]=useState(readOrder); const [systemReads]=useState(readOrder); const [hookReads]=useState(readOrder);
 const [out,setOut]=useState<{key:string;state:'running'|'done'|'failed';lines:string[];error?:string}|null>(null);
 // Each read is asked by its effect, and again by the "Try again" on its own line, which stands until the answer.
 const readLogs=useCallback(()=>logReads.ask(()=>getOps(company,'logs',{file,level}).then(answer=>answer.ok&&Array.isArray(answer.body.entries)?answer.body.entries:null),
  entries=>setLogs({state:'found',entries}),{failed:()=>setLogs({state:'failed',entries:[]})}),[company,file,level,logReads]);
 const readSystem=useCallback(()=>systemReads.ask(()=>getOps(company,'system').then(answer=>answer.ok&&answer.body.system?answer.body.system:null),
  value=>setSystem({state:'found',value}),{failed:()=>setSystem({state:'failed',value:null})}),[company,systemReads]);
 const readHooks=useCallback(()=>hookReads.ask(()=>getOps(company,'hooks').then(answer=>answer.ok&&Array.isArray(answer.body.hooks)?answer.body.hooks:null),
  value=>setHooks({state:'found',value}),{failed:()=>setHooks({state:'failed',value:[]})}),[company,hookReads]);
 useEffect(()=>{
  // Another file or level is a new question: what was asked for the one before is not drawn under it.
  const leave=readLogs();
  let left=false; queueMicrotask(()=>{ if(!left) setLogs({state:'reading',entries:[]}); });
  return ()=>{ left=true; leave(); };
 },[readLogs]);
 useEffect(()=>readSystem(),[readSystem]);
 useEffect(()=>readHooks(),[readHooks]);
 const run=async(action:'doctor'|'audit'|'prompt',key:string)=>{
  if(out?.state==='running') return;
  setOut({key,state:'running',lines:[]});
  try {
   const response=await fetch('/api/engine-ops',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,action})});
   const body=await response.json().catch(()=>({})) as {lines?:string[],error?:string};
   setOut({key,state:response.ok?'done':'failed',lines:response.ok&&Array.isArray(body.lines)?body.lines:[],...(!response.ok&&body.error?{error:body.error}:{})});
  } catch { setOut({key,state:'failed',lines:[]}); }
 };
 const stats=system.value;
 const tray=out&&<pre className="ag-pre" id="engine-action-out" role="status" aria-live="polite">{out.lines.join('\n')||t(out.state==='running'?'engineRunning':out.state==='failed'?out.error??'engineOpsFailed':'engineActionDone')}</pre>;
 return <div className="dp-sections engine-ops">
  <section className="dp-sec" aria-labelledby="en-h-logs">
   <h4 className="dp-label" id="en-h-logs"><span>{t('engineLogs')}</span></h4>
   <div className="panel-card">
    <div className="md-row__sec">
     <div className="od-row ag-wrap">
      <label className="set-field"><span className="set-label">{t('engineLogFile')}</span>
       <select className="set-input" value={file} aria-label={t('engineLogFile')} onChange={event=>setFile(event.target.value as typeof files[number])}>
        {files.map(name=><option key={name} value={name}>{name}</option>)}
       </select></label>
      <div className="segmented" role="group" aria-label={t('engineLogLevel')}>
       {([['all',t('engineLogAll')],['warning',t('engineLogWarnings')],['error',t('engineLogErrors')]] as const).map(([value,label])=>
        <button key={value} type="button" aria-pressed={level===value} onClick={()=>setLevel(value)}>{label}</button>)}
      </div>
     </div>
    </div>
    {logs.state==='reading'?<p className="panel-empty" role="status">{t('settingsPartReading')}</p>
     :logs.state==='failed'?<p className="panel-empty" role="alert"><span>{t('engineLogUnread')}</span> <TryAgain again={readLogs}/></p>
     :logs.entries.length?<ul className="ag-lines st-logs" aria-label={t('engineLogs')}>{logs.entries.map((entry,index)=>
       <li key={index} className="st-log" title={entry.raw}>
        {entry.timestamp?<>
          <code className="st-log__t" dir="ltr">{entry.timestamp}</code>
          <span className={`st-log__level st-log__level--${entry.level}`}>{entry.level}</span>
          <span className="st-log__source" dir="ltr">{entry.source}</span>
          <span className="st-log__message" dir="ltr">{entry.message}</span>
         </>:<code dir="ltr">{entry.raw}</code>}
       </li>)}</ul>
     :<p className="panel-empty">{t('engineLogNone')}</p>}
   </div>
  </section>
  <section className="dp-sec" aria-labelledby="en-h-health">
   <h4 className="dp-label" id="en-h-health"><span>{t('engineHealth')}</span></h4>
   <div className="panel-card">
    <div className="od-row ag-wrap engine-actions">
     <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(out?.state==='running')} onClick={()=>run('doctor','doctor')}>{t('engineDoctor')}</button>
     <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(out?.state==='running')} onClick={()=>run('audit','audit')}>{t('engineAudit')}</button>
     <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(out?.state==='running')} onClick={()=>run('prompt','prompt')}>{t('enginePrompt')}</button>
     {out?.state==='running'&&<span className="set-hint is-saving" role="status">{t('engineRunning')}</span>}
    </div>
    {out&&tray}
    <h5 className="dp-label engine-sub">{t('engineSystem')}</h5>
    {system.state==='reading'?<p className="panel-empty" role="status">{t('settingsPartReading')}</p>
     :!stats?<p className="panel-empty" role="alert"><span>{t('engineSystemUnread')}</span> <TryAgain again={readSystem}/></p>
     :<ul className="panel-card engine-system">
      {stats.version&&<li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('engineVersion')}</span></span><span className="panel-row__meta">{stats.version}</span></li>}
      {stats.os&&<li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{stats.os}</span></span><span className="panel-row__meta">{[stats.arch,stats.hostname].filter(Boolean).join(' · ')}</span></li>}
      <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('engineCpu')}</span></span><span className="panel-row__meta">{stats.cpuPercent===null?'—':`${Math.round(stats.cpuPercent)}%`}{stats.cpuCount?` · ${t(stats.cpuCount===1?'engineCoresOne':'engineCores',String(stats.cpuCount))}`:''}</span></li>
      {stats.memory&&<li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('engineMemory')}</span></span><span className="panel-row__meta">{size(stats.memory.used)} / {size(stats.memory.total)}{stats.memory.percent!==null?` · ${Math.round(stats.memory.percent)}%`:''}</span></li>}
      {stats.disk&&<li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('engineDisk')}</span></span><span className="panel-row__meta">{size(stats.disk.used)} / {size(stats.disk.total)}{stats.disk.percent!==null?` · ${Math.round(stats.disk.percent)}%`:''}</span></li>}
      <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('engineUpSince')}</span></span><span className="panel-row__meta">{uptime(stats.uptimeSeconds)}</span></li>
     </ul>}
   </div>
  </section>
  <section className="dp-sec" aria-labelledby="en-h-hooks">
   <h4 className="dp-label" id="en-h-hooks"><span>{t('engineHooks')}</span></h4>
   <div className="panel-card">
    {hooks.state==='reading'?<p className="panel-empty" role="status">{t('settingsPartReading')}</p>
     :hooks.state==='failed'?<p className="panel-empty" role="alert"><span>{t('engineHooksUnread')}</span> <TryAgain again={readHooks}/></p>
     :!hooks.value.length?<p className="panel-empty">{t('engineHooksNone')}</p>
     :<ul>{hooks.value.map((hook,index)=><li key={index} className="panel-row">
      <span className="panel-row__text"><span className="panel-row__t"><code>{hook.event}</code></span><span className="panel-row__d"><code dir="ltr">{hook.command}</code></span></span>
      <span className="panel-row__meta">{hook.allowed?t('engineHooksAllowed'):t('engineHooksWaiting')}</span></li>)}</ul>}
   </div>
  </section>
  <section className="dp-sec" aria-labelledby="en-h-training">
   <h4 className="dp-label" id="en-h-training"><span>{t('engineTraining')}</span></h4>
   {/* It stays off on every install, so it is a fact, never a switch that does nothing (ADR 0073). */}
   <div className="panel-card"><FactRow id="en-training" label={t('engineTrainingSwitch')} value={t('engineTrainingOff')} hint={t('engineTrainingBody')}/></div>
  </section>
  <section className="dp-sec" aria-labelledby="en-h-dashboard">
   <h4 className="dp-label" id="en-h-dashboard"><span>{t('engineDashboard')}</span></h4>
   <div className="panel-card">
    <Link className="btn btn--secondary btn--sm engine-open" href={`/c/${slug}/hermes`}><SettingsIcon name="forward"/><span>{t('engineOpen')}</span></Link></div>
  </section>
 </div>;
}
