'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useState } from 'react';
import { send } from './settings-saved';
import { toast } from './toast';
import { useSettingsRedraw } from './settings-redraw';
import { counted } from '@/lib/i18n.mjs';
import { AgentsOlder, agentsOlder } from './agents-older';
import { TryAgain } from './try-again';

// The Skills screen's hub (#1259), for an Administrator alone: search the agent engine's skills hub, read one Skill (what
// it says it is, its whole SKILL.md, the files it brings and the engine's own install check of it) before anything is
// installed, install it for one Agent or for every Agent, and see, update and remove what is installed from the hub. Every
// list is read from the engine through /api/skill-hub each time (lib/company-skill-hub.mjs): gtmworks keeps none. The
// screen's own words are given by the server component that draws it, so this part ships no catalogue.
type Listing={name:string,description:string,identifier:string,source:string,trust:string,tags:string[]};
type Finding={severity:string,category:string,file:string,line:number|null,description:string};
type HubSkill=Listing&{text:string,files:string[],scan:{verdict:string,policy:string,findings:Finding[]}|null};
type Held={name:string,identifier:string,trust:string,update:boolean,edited:boolean,status:string};
type Place={id:string,name:string|null,skills:Held[]|null,older?:boolean};
const errors:Record<string,string>={skillHubExists:'hubErrorExists',skillHubRefused:'hubErrorRefused',skillHubShared:'hubErrorShared',skillHubNotAllowed:'hubErrorNotAllowed',
 skillHubNoEngine:'hubErrorNoEngine',skillHubEdited:'hubErrorEdited',skillHubCurrent:'hubErrorCurrent',skillHubAbsent:'hubErrorAbsent',skillHubNotOwn:'hubErrorNotOwn'};

async function read<T>(path:string):Promise<{ok:boolean,data:T|null}> {
 try {
  const response=await fetch(path,{headers:{Accept:'application/json'},cache:'no-store'});
  return {ok:response.ok,data:response.ok?await response.json() as T:null};
 } catch { return {ok:false,data:null}; }
}

export function SkillHub({company,text}:{company:string,text:Record<string,string>}) {
 const s=useCallback((key:string,...values:unknown[])=>(text[key]??key).replace(/\{(\d+)\}/g,(_,at)=>String(values[Number(at)]??'')),[text]);
 const redraw=useSettingsRedraw();
 const [query,setQuery]=useState(''); const [results,setResults]=useState<Listing[]|null>(null); const [more,setMore]=useState(false);
 const [searching,setSearching]=useState(false); const [searchFailed,setSearchFailed]=useState(false);
 const [open,setOpen]=useState<HubSkill|null>(null); const [opening,setOpening]=useState(''); const [openFailed,setOpenFailed]=useState(false);
 const [place,setPlace]=useState('company'); const [busy,setBusy]=useState(''); const [error,setError]=useState('');
 const [places,setPlaces]=useState<Place[]|null>(null); const [placesFailed,setPlacesFailed]=useState(false); const [again,setAgain]=useState(0);
 const [placeReads]=useState(readOrder); const [searches]=useState(readOrder); const [opens]=useState(readOrder);
 const base=`/api/skill-hub?${new URLSearchParams({company})}`;
 // The places a Skill may go, as the read of what is installed names them: every Agent, and each Agent whose profile is its own.
 const placeName=(id:string)=>id==='company'?s('hubForCompany'):places?.find(one=>one.id===id)?.name??'';
 const agents=(places??[]).filter(one=>one.id!=='company');

 // The hub says of no Skill whether it has an update: said once over them all, not on each.
 const installed=(places??[]).flatMap(one=>one.skills??[]);
 const uncheckable=installed.length>1&&installed.every(held=>!held.update&&held.status!=='unchecked'&&held.status!=='up_to_date');

 useEffect(()=>{
  const left=new AbortController();
  // Each place's own record first, drawn at once; then the hub's sources are asked which Skill has an update.
  // One after the other, so the quick read can never land over the checked one.
  (async()=>{
   const quick=(await placeReads.take(()=>read<{places:Place[]}>(`${base}&check=false`),left.signal))?.answer;
   if(!quick) return;
   if(quick.ok) setPlaces(quick.data?.places??null);
   const checked=(await placeReads.take(()=>read<{places:Place[]}>(base),left.signal))?.answer;
   if(!checked) return;
   // A place whose check could not be read keeps what its own record said, each Skill's update unknown.
   const known=new Map((quick.data?.places??[]).map(place=>[place.id,place.skills]));
   if(checked.ok) setPlaces((checked.data?.places??[]).map(place=>place.skills!==null?place
    :{...place,skills:known.get(place.id)?.map(held=>({...held,update:false,status:'unavailable'}))??null}));
   setPlacesFailed(!checked.ok&&!quick.ok);
  })();
  return ()=>left.abort();
 },[base,again,placeReads]);

 const search=async(event:React.FormEvent)=>{
  event.preventDefault();
  const words=query.trim(); if(!words||searching) return;
  // A Skill still being opened from the list before is not opened over the new one.
  opens.fence(); setOpening('');
  setSearching(true); setSearchFailed(false); setOpen(null);
  const answer=(await searches.take(()=>read<{skills:Listing[],more?:boolean}>(`${base}&${new URLSearchParams({search:words})}`)))?.answer;
  if(!answer) return;
  setSearching(false); setResults(answer.data?.skills??null); setMore(answer.data?.more===true); setSearchFailed(!answer.ok);
 };
 const show=async(identifier:string)=>{
  setOpening(identifier); setOpenFailed(false); setError('');
  const answer=(await opens.take(()=>read<{skill:HubSkill}>(`${base}&${new URLSearchParams({skill:identifier})}`)))?.answer;
  if(!answer) return;
  setOpening(''); setOpen(answer.data?.skill??null); setOpenFailed(!answer.ok);
 };
 // One change through the route; the installed lists are read again whatever the answer, so they show what the engine holds.
 const change=async(key:string,body:Record<string,unknown>,done:(name:string,openKept:boolean)=>string)=>{
  if(busy) return;
  setBusy(key); setError('');
  const answer=await send('/api/skill-hub',{company,...body});
  setBusy('');
  // A change the Engine holds that could not ask the open Conversations to rebuild their prompt is said so (#2538).
  if(answer.ok) toast(done(String(answer.data?.name??''),answer.data?.openKept===true));
  else setError(answer.error===agentsOlder?agentsOlder:s(errors[answer.error]??'hubErrorFailed'));
  setAgain(value=>value+1);
  // The Skills page the browser keeps from before shows what the engine holds now too.
  redraw.inPlace();
 };

 return <section className="panel agents-panel section-title skills-controls" id="skill-hub" aria-labelledby="skill-hub-h">
  <h2 id="skill-hub-h">{s('hubTitle')}</h2>
  <p>{s('hubIntro')}</p>
  <form className="agent-create-form" role="search" onSubmit={search}>
   <label htmlFor="skill-hub-q">{s('hubSearchLabel')}</label>{' '}
   <input id="skill-hub-q" className="field" type="search" dir="auto" maxLength={100} value={query} onChange={event=>setQuery(event.target.value)} required/>
   <button className="button" disabled={searching}>{searching?s('hubSearching'):s('hubSearch')}</button>
  </form>
  {searchFailed&&<p role="status" id="skill-hub-unread">{s('hubNotRead')}</p>}
  {results&&results.length===0&&<p className="empty" role="status" id="skill-hub-none">{s('hubNoResults')}</p>}
  {results&&results.length>0&&<ul className="detail-rows" id="skill-hub-results">{results.map(one=><li key={one.identifier} className="detail-row">
   <div className="agent-row-main"><p><strong dir="ltr">{one.name}</strong>{s(`hubTrust${one.trust}`)}</p>
    {one.description&&<p dir="auto" lang="en">{one.description}</p>}
    {/* Its address in the hub is on the Skill once read; here only to tell two of one name apart (#4459). */}
    {results.some(other=>other!==one&&other.name===one.name)&&<p dir="ltr"><code>{one.identifier}</code></p>}</div>
   <button type="button" className="button" aria-label={s('hubReadLabel',one.name)} disabled={!!opening} onClick={()=>show(one.identifier)}>{opening===one.identifier?s('hubReading'):s('hubRead')}</button>
  </li>)}</ul>}
  {results&&results.length>0&&more&&<p role="status" id="skill-hub-more">{s('hubMoreResults',results.length)}</p>}
  {openFailed&&<p role="status">{s('hubNotRead')}</p>}
  {open&&<article className="detail-row" id="skill-hub-open" aria-labelledby="skill-hub-open-h">
   <div className="agent-row-main">
    <h3 id="skill-hub-open-h" dir="ltr">{open.name}</h3>
    <p>{s(`hubTrust${open.trust}`)}{' · '}<bdi dir="ltr"><code>{open.identifier}</code></bdi></p>
    {open.description&&<p dir="auto" lang="en">{open.description}</p>}
    <p>{s('hubFiles',open.files.join(', '))}</p>
    <h4>{s('hubText')}</h4>
    <pre dir="ltr" lang="en" tabIndex={0} id="skill-hub-text" style={{whiteSpace:'pre-wrap',maxHeight:'24rem',overflow:'auto'}}>{open.text}</pre>
    <h4>{s('hubCheckTitle')}</h4>
    <p>{s('hubChecked')}</p>
    {open.scan?<div id="skill-hub-scan"><p>{open.scan.verdict==='safe'&&open.scan.findings.length>0?s(...counted('hubVerdictsafe',open.scan.findings.length)):s(`hubVerdict${open.scan.verdict}`)} {s(`hubPolicy${open.scan.policy}`)}</p>
     {open.scan.findings.length>0&&<ul dir="ltr" lang="en">{open.scan.findings.map((found,at)=><li key={at}>{s('hubFinding',found.severity,`${found.file}${found.line?`:${found.line}`:''}`,found.description)}</li>)}</ul>}</div>
     :<p id="skill-hub-scan">{s('hubNoScan')}</p>}
    {open.scan?.policy!=='block'&&<form className="agent-create-form" onSubmit={event=>{ event.preventDefault(); change('install',{action:'install',agent:place,identifier:open.identifier},(name,kept)=>s(kept?'hubInstalledOpenKept':'hubInstalled',name||open.name)); }}>
     <label htmlFor="skill-hub-for">{s('hubFor')}</label>{' '}
     <select id="skill-hub-for" className="field" value={place} onChange={event=>setPlace(event.target.value)}>
      <option value="company">{s('hubForCompany')}</option>
      {agents.map(agent=><option key={agent.id} value={agent.id}>{agent.name}</option>)}
     </select>
     <button className="button" disabled={!!busy}>{busy==='install'?s('hubInstalling'):s('hubInstall')}</button>
    </form>}
   </div>
  </article>}
  {error&&error!==agentsOlder&&<p role="alert" id="skill-hub-error">{error}</p>}
  <h3>{s('hubInstalledTitle')}</h3>
  {(error===agentsOlder||places?.some(one=>one.older))&&<p id="skill-hub-older"><AgentsOlder company={company} onUpdated={()=>{ setError(''); setAgain(value=>value+1); }}/></p>}
  {uncheckable&&<p role="status">{s('hubUpdateUnknown')}</p>}
  {placesFailed&&!places&&<p role="status"><span>{s('hubPlacesNotRead')}</span> <TryAgain again={()=>setAgain(count=>count+1)}/></p>}
  {places&&(places.every(one=>one.skills?.length===0)?<p className="empty" id="skill-hub-installed-none">{s('hubNone')}</p>
   :<div className="detail-rows" id="skill-hub-installed">{places.filter(one=>one.skills===null?!one.older:one.skills.length>0).map(one=>
    <div key={one.id} className="detail-row" role="group" aria-label={placeName(one.id)}><div className="agent-row-main">
     <strong dir="auto">{placeName(one.id)}</strong>
     {one.skills===null?<p><span>{s('hubPlaceNotRead')}</span> <TryAgain again={()=>setAgain(count=>count+1)}/></p>:<ul>{one.skills.map(held=>{
      const key=`${one.id}:${held.name}`;
      return <li key={held.name}><span dir="ltr">{held.name}</span>{held.status!=='unchecked'&&(held.update||held.status!=='up_to_date'&&!uncheckable)&&<>{' · '}{s(held.update?'hubUpdateAvailable':'hubUpdateUnknown')}</>}
       {held.update&&held.edited&&<>{' '}{s('hubEdited')}</>}
       {held.update&&<>{' '}<button type="button" className="button" disabled={!!busy} aria-label={s('hubUpdateLabel',held.name,placeName(one.id))}
        onClick={()=>change(`update:${key}`,{action:'update',agent:one.id,name:held.name,force:held.edited},(name,kept)=>s(kept?'hubUpdatedOpenKept':'hubUpdated',name||held.name))}>{busy===`update:${key}`?s('hubWorking'):held.edited?s('hubUpdateAnyway'):s('hubUpdate')}</button></>}
       {' '}<button type="button" className="button" disabled={!!busy} aria-label={s('hubRemoveLabel',held.name,placeName(one.id))}
        onClick={()=>change(`remove:${key}`,{action:'remove',agent:one.id,name:held.name},(name,kept)=>s(kept?'hubRemovedOpenKept':'hubRemoved',name||held.name))}>{busy===`remove:${key}`?s('hubWorking'):s('hubRemove')}</button>
      </li>;
     })}</ul>}
    </div></div>)}</div>)}
 </section>;
}
