'use client';
// The Apps a made Agent starts with, on its card (#2517): the make tool gives the new Agent the main Agent's Apps
// (#1135, ADR 0020), and the person who asked for it is told which, each with its state, and may take any one from that
// Agent alone. The list is the tool's answer, which the session keeps; each App's state is read now from the Agent's own
// profile as its Connected tools do (app/agent-tools-read.ts), the tool's answer standing until that read lands or when it
// cannot be read. An App the Agent no longer has reads as taken away, so a reload never offers it again. Undo is the
// Owner's only, and is the one remove the App's page and the Agent's details make (app/agent-app-remove.ts), which logs the
// person who pressed. An Agent made with no App draws nothing.
import { useState } from 'react';
import { AppTile } from '@/components/app-tile';
import { useI18n } from '@/lib/i18n-client';
import { appByKey, customApp } from '@/lib/app-catalogue.mjs';
import type { MadeAgent, MadeApp } from '@/lib/conversations';
import { toast } from '@/app/toast';
import { removeAgentApp } from '@/app/agent-app-remove';
import { useAgentToolsRead, settledState, toolStateWords, toolStatesWaiting } from '@/app/agent-tools-read';
import { useComposerPlace } from '@/app/conversation-composer';
import { appsChanged } from '@/app/company-apps-read';
import { useAppsReader } from '@/app/apps-sheet-open';
import { useCardText } from '@/app/agent-card-text';

// The words of the state the tool gave an App, until the Agent's profile says better.
const givenWords:Record<MadeApp['state'],string>={working:'agentToolConnected',sign_in:'agentToolWaiting',had:'agentToolConnected'};

export function MadeApps({agent}:{agent:MadeAgent}) {
 return agent.apps.length?<AppsRow agent={agent}/>:null;
}

function AppsRow({agent}:{agent:MadeAgent}) {
 const {t}=useI18n(); const {c}=useCardText(); const place=useComposerPlace();
 const company=place?.company??'';
 const reader=useAppsReader(company);
 // No Company's place (a card drawn alone): the tool's answer is all there is, and nothing is read.
 const {tools,tested}=useAgentToolsRead({company,agent:agent.id,given:place?undefined:null});
 const [taken,setTaken]=useState<ReadonlySet<string>>(()=>new Set()); const [failed,setFailed]=useState<string|null>(null);
 const [pending,setPending]=useState<string|null>(null);
 const owner=place?.owner===true;
 const undo=async(app:string,name:string)=>{
  setFailed(null); setPending(app);
  const done=await removeAgentApp({company,agent:agent.id,app});
  setPending(null);
  if(!done) { setFailed(app); return; }
  setTaken(now=>new Set(now).add(app));
  toast(c('madeAgentAppUndone',name,agent.name),{icon:'x'});
  void appsChanged(reader);
 };
 return <div className="kv__row ac-apps"><dt>{c('madeAgentApps')}</dt><dd>
  <ul className="ac-apps__list">{agent.apps.map(given=>{
   const tool=tools?.find(one=>one.key===given.app);
   const away=taken.has(given.app)||(Array.isArray(tools)&&(!tool||tool.state==='missing'));
   const entry=appByKey(given.app)??customApp(given.app);
   const name=tool?.name??entry.name;
   const state=tool?settledState(tool,tested):null;
   const words=away?c('madeAgentAppGone'):state?t(toolStateWords[state]):t(givenWords[given.state]);
   const waiting=!away&&(state?toolStatesWaiting.has(state):given.state==='sign_in');
   return <li key={given.app} data-app={given.app} data-state={away?'gone':state??given.state}>
    <span className="ac-apps__who"><AppTile app={entry}/><bdi className="ac-apps__name">{name}</bdi>
     <span className={waiting?'ac-apps__state ac-apps__state--wait':'ac-apps__state'}>{words}</span></span>
    {owner&&!away&&<button type="button" className="link-btn" aria-label={c('madeAgentAppUndoLabel',name,agent.name)} disabled={pending===given.app} onClick={()=>void undo(given.app,name)}>{c('madeAgentAppUndo')}</button>}
    {failed===given.app&&<span className="ac-apps__err" role="alert">{c('madeAgentAppUndoFailed',name)}</span>}
   </li>;
  })}</ul>
 </dd></div>;
}
