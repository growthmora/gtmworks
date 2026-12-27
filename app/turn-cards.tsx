'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { counted } from '@/lib/i18n.mjs';
import { rawLine, type StepsBidiText, type StepsText } from '@/app/run-steps';
import type { ChangedFile, SubagentCard as Subagent, SubagentLine } from '@/lib/conversations';

// The cards a Turn leaves under its reply (#1488, spec #1460 B10, B13 and B61; design-reference-conversation/
// 5-reading-a-reply.html, "The sub-agent and 'files changed' cards", states c1 to c4, and the compacted line): a sub-agent
// it handed work to, the files it changed, and the line where the Engine compacted a message it can no longer show.
// - A sub-agent: its goal, and while it works the newest three of its Steps as they come, the newest with a caret; once
//   done, its result in one line and how long it took, what it did one press away. Its view as it works is the socket's
//   (lib/engine/turns.mjs), relayed by the live route while this page is open (useSubagentRelay); the session says only
//   whether it ended, and how long it took.
// - The files a Turn changed: how many, how many are new, the lines added and removed, and opened, each file with New or
//   Edited and its own counts. A file of the Agent's own folder opens as a file the reply names does.

type Text=(key:string,...values:unknown[])=>string;
type View=Subagent&{lines?:SubagentLine[]};

const doneTag=(sub:View,c:Text)=>{
 if(sub.state==='working') return <span className="tag tag--ink"><span className="dot dot--run" aria-hidden="true"/>{c('subagentWorking')}</span>;
 if(sub.state==='stopped') return <span className="tag"><ShellIcon name="stop"/>{c('subagentStopped')}</span>;
 if(sub.state==='failed') return <span className="tag">{c('subagentFailed')}</span>;
 const timed=sub.seconds!==undefined;
 return <span className="tag"><ShellIcon name="passed"/>{sub.state==='ended'?timed?c('subagentEnded',sub.seconds):c('subagentEndedNow'):timed?c('subagentDone',sub.seconds):c('subagentDoneNow')}</span>;
};

export function Relay({id,lines,from,now,c,cb}:{id:string,lines:SubagentLine[],from:number,now:boolean,c:Text,cb:StepsBidiText}) {
 return <ol className="relay" id={id} aria-label={c('subagentRelay')}>{lines.slice(from).map((line,at)=>{
  const newest=now&&from+at===lines.length-1;
  return <li key={from+at} className={newest?'is-now':undefined}>{rawLine(line,c as StepsText,cb)}
   {newest&&<span className="relay__caret" aria-hidden="true"/>}</li>;
 })}</ol>;
}

/** A sub-agent the Turn handed work to. `agent`: the Agent it works for, whose face it shows. */
export function SubagentCard({sub,agent,face,c,cb}:{sub:View,agent:string,face:string,c:Text,cb:StepsBidiText}) {
 const [open,setOpen]=useState(false);
 const id=useId();
 const [title,...rest]=sub.goal.trim().split('\n');
 const lines=sub.lines??[];
 const working=sub.state==='working';
 const toggle=(label:string,icon=false)=><button type="button" className="link-btn" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}>
  {icon&&<ShellIcon name="chevronDown" className="chev"/>}<span>{label}</span></button>;
 return <section className="tcard" aria-label={c('subagentLabel',title||agent)} data-card="subagent" data-subagent={sub.id} data-state={sub.state}>
  <div className="tcard__head"><span aria-hidden="true"><AgentFace agent={face} name={agent} size={24} state={working?'working':'idle'}/></span>
   <span className="tcard__titles"><span className="tcard__t" dir="auto">{title||agent}</span><span className="tcard__m"><bdi>{c('subagentFor',agent)}</bdi></span></span>
   <span className="tcard__end" role="status">{doneTag(sub,c)}</span></div>
  <div className="tcard__body">
   {!!rest.join('\n').trim()&&<p className="tcard__task" dir="auto">{rest.join('\n').trim()}</p>}
   {working||sub.state==='stopped'?<>
    {!!lines.length&&<Relay id={id} lines={lines} from={open?0:Math.max(0,lines.length-3)} now={working} c={c} cb={cb}/>}
    {lines.length>3&&toggle(open?c('subagentShowLast'):c(...counted('subagentShowAll',lines.length)))}
   </>:<>
    {!!sub.summary&&<p className="tcard__out"><ShellIcon name="check"/><span dir="auto">{sub.summary}</span></p>}
    {!!lines.length&&<>{toggle(c('subagentWhat'),true)}{open&&<Relay id={id} lines={lines} from={0} now={false} c={c} cb={cb}/>}</>}
   </>}
  </div>
 </section>;
}

const Counts=({added,removed,c}:{added:number,removed:number,c:Text})=><span className="diffn" aria-label={c('fileLines',added,removed)}>
 <span aria-hidden="true">+{added}</span><span className="del" aria-hidden="true">−{removed}</span></span>;

/** The files the Turn changed, folded to one line until opened. */
export function FilesChanged({files,href,c,t}:{files:ChangedFile[],href:(file:ChangedFile)=>string,c:Text,t:Text}) {
 const [open,setOpen]=useState(false);
 const id=useId();
 const made=files.filter(file=>file.made).length;
 const added=files.reduce((sum,file)=>sum+file.added,0); const removed=files.reduce((sum,file)=>sum+file.removed,0);
 return <section className="tcard" data-card="files-changed">
  <button type="button" className="tcard__head" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}>
   <span className="tcard__ic"><ShellIcon name="diff"/></span>
   <span className="tcard__titles"><span className="tcard__t">{c(...counted('filesChanged',files.length))}</span><span className="tcard__m">{c('filesChangedMeta',made,files.length-made)}</span></span>
   <Counts added={added} removed={removed} c={c}/><ShellIcon name="chevronDown" className="chev"/></button>
  <ul className="flist" id={id} hidden={!open}>{files.map(file=><li key={file.id} data-file={file.key}>
   <ShellIcon name="file"/>
   {file.key&&file.state!=='notNow'?<a className="flist__p" dir="ltr" href={href(file)} download={file.name.split('/').pop()} target="_blank" rel="noreferrer" aria-label={t('attachOpen',file.name)}>{file.name}</a>:<span className="flist__p" dir="ltr">{file.name}</span>}
   <span className="tag">{c(file.made?'fileNew':'fileEdited')}</span><Counts added={file.added} removed={file.removed} c={c}/></li>)}</ul>
 </section>;
}

/** Where the Engine compacted a message it can no longer show: one plain line. */
export const CompactedLine=({c}:{c:Text})=><p className="compacted"><ShellIcon name="archive"/><span>{c('conversationCompacted')}</span></p>;

/**
 * The sub-agents' views as they work (#1488), relayed by the live route from the socket gtmworks holds, while the page
 * shows a sub-agent's card: read once as the card is drawn, which gives what the server kept of one that ended, and on
 * while one works. Once none works, `ended` is told, so the page reads on: the Engine then answers the sub-agents' result
 * in a Turn of its own. A read cut short is read again, more slowly each time.
 */
export function useSubagentRelay(company:string,conversation:string,cards:Subagent[],ended:()=>void) {
 const [views,setViews]=useState<ReadonlyMap<string,View>>(new Map());
 const endedRef=useRef(ended); useEffect(()=>{ endedRef.current=ended; });
 const ids=cards.map(card=>card.id).join(' ');
 const working=cards.some(card=>card.state==='working');
 useEffect(()=>{
  if(!ids) return;
  const stopped=new AbortController();
  void (async()=>{
   for(let failures=0;!stopped.signal.aborted;) {
    let end:string|null=null; let told=false; let moved=false;
    try {
     const response=await fetch(`/api/conversation-live?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&subagents=1`,{cache:'no-store',signal:stopped.signal});
     if(response.status===401||response.status===403||response.status===404) return;
     if(!response.ok||!response.body) throw new Error('unread');
     const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
     let buffer='';
     for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      buffer+=value;
      for(let at=buffer.indexOf('\n');at>=0;at=buffer.indexOf('\n')) {
       const line=JSON.parse(buffer.slice(0,at)) as {relay?:View[],end?:string,moved?:true}; buffer=buffer.slice(at+1);
       if(line.relay) { told=true; const now=line.relay; setViews(new Map(now.map(view=>[view.id,view]))); }
       else if(line.end) end=line.end;
       else if(line.moved) moved=true;
      }
     }
    } catch { if(stopped.signal.aborted) return; }
    if(stopped.signal.aborted) return;
    // Another process of gtmworks's server holds them from here on (#4494): read there at once.
    if(moved) { failures=0; continue; }
    // None works here: the page reads its session again, which says how each ended. While a card still says one works
    // (its result not stored yet, or this process lost its view), both are read again, more slowly each time, until
    // the session says it ended.
    if(end==='none') { if(!working) return; if(told) { endedRef.current(); failures=0; } }
    failures++;
    await new Promise(resolve=>setTimeout(resolve,Math.min(1000*2**failures,30000)));
   }
  })();
  return ()=>stopped.abort();
 },[company,conversation,ids,working]);
 return views;
}

/** A card as the page draws it: the session's, with what the relay says of it. The session's end is kept over a relay
 * that still has it working (its events were let go); the relay's end, over a session that has not stored it yet, and
 * over the batch's "ended", which does not say which of its sub-agents ended well. */
export function withRelay(card:Subagent,views:ReadonlyMap<string,View>):View {
 const view=views.get(card.id);
 if(!view) return card;
 // An older page's card whose result was not read (`unread`) takes the relay's state, working included.
 const state=card.state==='working'||card.unread||card.state==='ended'&&view.state!=='working'?view.state:card.state;
 return {...card,lines:view.lines,count:view.count,...(view.summary?{summary:view.summary}:{}),state,...(card.seconds===undefined&&view.seconds!==undefined?{seconds:view.seconds}:{})};
}
