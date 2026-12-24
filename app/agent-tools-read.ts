'use client';
// An Agent's Apps as the Engine's profile holds them, read by the browser from GET /api/company-apps (#204, #770, #2514):
// the list at once, each App that is on and not yet tested as `checking` (until its own test answers, in a part that asks
// the tests; for good in one that asks none, which never says "Checking…", #4835), and the list kept for a minute so a
// slow moment never reads as "can't be read". The details' Connected tools (app/connected-tools.tsx) and the Agent's
// page in Settings (app/settings-agent-tools.tsx) both read through here, so the states are the one Connect apps computes
// (lib/company-apps.mjs) and never a second classification.
import { useCallback, useEffect, useRef, useState } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { useReadOpen } from './settled';
import type { AgentTool } from '@/lib/company-apps.mjs';

export type AgentToolItem=AgentTool&{use:string};
// The last good list of each Agent's tools this browser read (#770), shown for a minute while a new read runs or fails.
const keptTools=new Map<string,{tools:AgentToolItem[],at:number}>();
const keptFor=60000;
const keptOf=(key:string)=>{ const kept=keptTools.get(key); return kept&&Date.now()-kept.at<keptFor?kept.tools:undefined; };

// The words of each state, the ones Connect apps and the details' Connected tools say (lib/messages/areas/agent.*.json),
// and the states drawn as waiting for a person or the Engine rather than as settled.
export const toolStateWords:Record<AgentToolItem['state'],string>={connected:'agentToolConnected',waiting:'agentToolWaiting',attention:'agentToolAttention',
 unchecked:'agentToolUnchecked',turnedOff:'agentToolOff',missing:'agentToolMissing',checking:'agentToolChecking'};
export const toolStatesWaiting:ReadonlySet<AgentToolItem['state']>=new Set(['waiting','attention','unchecked','checking']);

// The state a row shows once its own test may have answered: an App that is on is `checking` until then. In a part that
// asks no test, `checking` says only that the state is not known (#4835).
export const settledState=(tool:AgentToolItem,tested:Record<string,AgentToolItem['state']>):AgentToolItem['state']=>tool.state==='checking'?tested[tool.key]??'checking':tool.state;

// `given` is a list the caller already holds, which is then never read. undefined is a list still being read, null one
// that cannot be read. `reload` reads again (an App was signed in to elsewhere).
// `only`: the Apps whose own test is asked for; a part that shows a few of the Agent's Apps tests no others (#2517).
// `tests`: this part shows the Agent's Apps' states (the Agent's Tools tab, its Apps in Settings), so each App that is on is
// tested (#3892); any part that only draws the list (a Conversation's details and made-Agent card) asks no test, and draws
// no "Checking…" for an App that stays `checking` (#3927, #4835).
export function useAgentToolsRead({company,agent,given,only,tests=true}:{company:string,agent:string,given?:AgentToolItem[]|null,only?:readonly string[],tests?:boolean}) {
 // Until the read lands the list is undefined, or the last good list this browser read for the Agent in the last minute
 // (#770); a failed read keeps that list and is tried again, more slowly each time, and with none is null, still tried again.
 const [read,setRead]=useState<AgentToolItem[]|null|undefined>(()=>keptOf(`${company}:${agent}`)); const [reads,setReads]=useState(0);
 // Each connected app's own test (#770).
 const [tested,setTested]=useState<Record<string,AgentToolItem['state']>>({});
 // The apps whose test has answered or failed, in this round of tests.
 const [answered,setAnswered]=useState<{round:string,keys:readonly string[]}>({round:'',keys:[]});
 // A test that could not be made leaves its row `unchecked` (#4843), and the next read of the list starts a new round.
 const unmade=useRef(false); const [again,setAgain]=useState(0);
 // A request of the list is out, for the region's `aria-busy` (#2752): busy through a failed read's next request, settled in the pause before it.
 const [out,setOut]=useState(false);
 useEffect(()=>{
  if(given!==undefined) return;
  let live=true; let timer:ReturnType<typeof setTimeout>|undefined; let failures=0;
  const ask=()=>{ setOut(true); void readRoute(`/api/company-apps?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}`)
   .then(response=>response.ok?response.json():null).then(body=>Array.isArray(body?.tools)?body.tools as AgentToolItem[]:null).catch(()=>null)
   .then(tools=>{
    if(!live) return;
    setOut(false);
    if(tools) { keptTools.set(`${company}:${agent}`,{tools,at:Date.now()}); setRead(tools); if(unmade.current) { unmade.current=false; setAgain(count=>count+1); } return; }
    setRead(now=>now??null);
    failures++; timer=setTimeout(ask,Math.min(2000*2**(failures-1),30000));
   }); };
  ask();
  return ()=>{ live=false; clearTimeout(timer); };
 },[given,company,agent,reads]);
 // Each connected app's own test (#770), when this part asks them: its row reads "Checking…" until its answer, which no
 // other row waits for, or until its request fails (#4843).
 const checking=tests?(read??[]).filter(tool=>tool.state==='checking'&&(!only||only.includes(tool.key))).map(tool=>tool.key).join(','):'';
 const round=`${again}:${checking}`;
 useEffect(()=>{
  if(!checking) return;
  let live=true;
  for(const key of checking.split(',')) void fetch(`/api/company-apps?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}&test=${encodeURIComponent(key)}`,{cache:'no-store'})
   .then(response=>response.ok?response.json():null).catch(()=>null)
   .then(body=>{
    if(!live) return;
    const made=body?.state==='connected'||body?.state==='waiting'||body?.state==='attention'||body?.state==='unchecked';
    if(!made) unmade.current=true;
    setAnswered(now=>({round,keys:[...(now.round===round?now.keys:[]),key]})); setTested(now=>({...now,[key]:made?body.state:'unchecked'}));
   });
  return ()=>{ live=false; };
 },[round,checking,company,agent]);
 // The part is busy while its list is read, a request of it is out, or a test it asked for has not answered yet.
 useReadOpen(given===undefined&&(out||read===undefined||(tests&&(read??[]).some(tool=>tool.state==='checking'&&!(answered.round===round&&answered.keys.includes(tool.key))))));
 const reload=useCallback(()=>setReads(count=>count+1),[]);
 return {tools:given!==undefined?given:read,tested,reload};
}
