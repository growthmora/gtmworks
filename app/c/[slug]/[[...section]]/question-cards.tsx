'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { AgentFace } from '@/components/agent-face';
import { PersonFace } from '@/app/person-face';
import { ShellIcon } from '@/components/shell-icon';
import { useNow } from '@/app/conversation-row';
import { useZone } from '@/app/agent-made';
import { useSettingsRedraw } from '@/app/settings-redraw';
import { useSidebarRefresh } from '@/app/sidebar-live';
import { dismissToast, toast } from '@/app/toast';
import { askerName, pickSaid, questionChat, withoutAnswer, type Question } from '@/lib/agent-questions/words.mjs';
import { lineDirection } from '@/lib/card-description.mjs';
import { counted, locale } from '@/lib/i18n.mjs';
import { readOrder } from '@/lib/read-order';
import { snoozePresets } from '@/lib/sidebar.mjs';
import { workDate } from '@/lib/work-date.mjs';

// The questions Agents left for the reader (#5559, ADR 0103), each a card whole enough to answer with no chat opened: who asks and since
// when, the question, its facts, the Agent's pick, what happens without an answer, then the answers. A press, or words, goes to the
// server with the version the card showed; one that has changed since sends nothing, and the card says so over its new words. The cards
// follow the database while the page is open, so one answered in the chat, or in another browser, leaves by itself. While nobody can tell whether an answer went, only that one can be sent again.
// The reader's own Outside assistant leaves one too (#5561, ADR 0107): it came from no chat, so its answer stays with it for the assistant
// to read, and a Viewer answers it, for nothing is sent in the Company.
const readEvery=5000;
type Said={state?:string,question?:Question,error?:string};

/** The questions that wait, as the page was drawn with them and as they are read since. */
export function useQuestions(company:string,drawn:Question[]) {
 const [given,setGiven]=useState(drawn); const [questions,setQuestions]=useState(drawn); const [reads]=useState(readOrder);
 // A page drawn again brings its own.
 if(given!==drawn) { setGiven(drawn); setQuestions(drawn); }
 const reread=useCallback(()=>reads.ask(()=>fetch(`/api/agent-questions?company=${encodeURIComponent(company)}`,{cache:'no-store'}).then(async response=>response.ok?(await response.json() as {questions:Question[]}).questions:null,()=>null),
  read=>{ if(read) setQuestions(was=>JSON.stringify(was)===JSON.stringify(read)?was:read); }),[reads,company]);
 useEffect(()=>{
  const look=()=>{ if(document.visibilityState==='visible') void reread(); };
  const every=setInterval(look,readEvery); document.addEventListener('visibilitychange',look);
  return ()=>{ clearInterval(every); document.removeEventListener('visibilitychange',look); reads.fence(); };
 },[reread,reads]);
 const leave=useCallback((id:number)=>{ reads.fence(); setQuestions(was=>was.filter(question=>question.id!==id)); },[reads]);
 const reword=useCallback((question:Question)=>{ reads.fence(); setQuestions(was=>was.map(one=>one.id===question.id?question:one)); },[reads]);
 return {questions,leave,reword,reread};
}

export function QuestionCards({company,slug,me,writer,cards}:{company:string,slug:string,me:string,writer:boolean,cards:ReturnType<typeof useQuestions>}) {
 const {t}=useI18n(); const now=useNow(60000);
 if(!cards.questions.length) return null;
 return <><p className="waiting-why">{t('questionsStay')}</p>
  {cards.questions.map(question=><QuestionCard key={question.id} question={question} company={company} slug={slug} me={me} writer={writer} now={now} cards={cards}/>)}</>;
}

function QuestionCard({question,company,slug,me,writer,now,cards}:{question:Question,company:string,slug:string,me:string,writer:boolean,now:Date,cards:ReturnType<typeof useQuestions>}) {
 const {t}=useI18n(); const refresh=useSidebarRefresh(); const redraws=useSettingsRedraw(); const {leave,reword,reread}=cards; const {id,version,agent,assistant}=question; const asker=askerName(question); const may=writer||!!assistant;
 const [sending,setSending]=useState<string|null>(null); const [error,setError]=useState(''); const [unsent,setUnsent]=useState(false); const [writing,setWriting]=useState(false); const [words,setWords]=useState('');
 // One answer goes under one key however often it is sent again, so an answer that was lost on its way is never two messages.
 const tried=useRef<{version:number,answer:string,key:string}|null>(null); const field=useRef<HTMLTextAreaElement>(null); const out=useRef(false);
 useEffect(()=>{ if(writing) field.current?.focus(); },[writing]);
 // Words that came while the reader's finger was on its way are not the ones they read: a press in the second after them answers nothing.
 const redrawn=useRef({version,at:0}); useEffect(()=>{ if(redrawn.current.version!==version) redrawn.current={version,at:Date.now()}; },[version]);
 const changedNow=()=>{ setUnsent(true); toast(t('questionRewordedToast'),{icon:'alert'}); };
 const dir=lineDirection(`${question.question} ${question.facts.join(' ')}`)||'ltr'; const chat=questionChat(slug,question); const days=Math.floor((now.getTime()-Date.parse(question.asked_at))/86_400_000);
 // 9:00 tomorrow in UTC until hydrated, then in the reader's zone (useZone), so the server's draw and the browser's first offer the same.
 const zone=useZone(); const tomorrow=zone?`${new Date(now.getTime()+86_400_000).toISOString().slice(0,10)}T09:00:00Z`:snoozePresets(now).find(preset=>preset.key==='tomorrow')!.at; const puttable=!question.closes_at||Date.parse(question.closes_at)>Date.parse(tomorrow);
 const post=async(what:string,body:object,done:(said:Said)=>void)=>{
  if(out.current) return; out.current=true; setSending(what); setError('');
  try {
   const response=await fetch('/api/agent-questions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person:me,id,...body})});
   const said=await response.json() as Said;
   if(!response.ok) { setError(t(said.error??'questionFailed')); if(said.error==='questionNotFound') void reread(); return; }
   done(said);
  } catch { setError(t('questionFailed')); }
  finally { out.current=false; setSending(null); }
 };
 const gone=(said:string,open=false)=>{ leave(id); refresh?.(); redraws.inPlace(); toast(said,open&&chat?{action:{label:t('questionOpenChat'),run:()=>{ dismissToast(); redraws.to(chat,false); }}}:undefined); };
 const send=(answer:string)=>{
  const said=answer.trim(); if(!said) return; if(Date.now()-redrawn.current.at<1000) { changedNow(); return; }
  if(tried.current?.version!==version||tried.current.answer!==said) tried.current={version,answer:said,key:crypto.randomUUID()};
  void post(answer,{version,answer:said,key:tried.current.key},({state,question:now})=>{
   if(state==='sent') gone(t('questionSent'),true);
   else if(state==='kept') gone(t('questionKept',`\u2068${asker}\u2069`));
   else if(state==='over') gone(t('questionOver'));
   else if(state==='changed'&&now) { reword(now); changedNow(); }
   else if(state==='held'&&now) reword(now);
   else setError(t(state==='busy'?'questionBusy':'questionUnknown'));
  });
 };
 const later=()=>void post('later',{until:tomorrow},({state})=>gone(state==='later'?t('questionBackTomorrow',new Date(tomorrow).toLocaleTimeString(locale,{hour:'numeric',minute:'2-digit'})):t('questionOver')));
 // The Agent's own pick stands first, as the answer that is ready.
 const answers=[question.pick,...question.answers.filter(answer=>answer!==question.pick)]; const busy=sending!==null;
 return <article className="qcard" data-question={id} tabIndex={chat?undefined:-1} aria-label={t('questionLabel',asker,question.question)}>
  <span className="qcard__face" aria-hidden="true">{agent?<AgentFace agent={agent.id} size={28}/>:<PersonFace name={asker} photo={null} size={28}/>}</span>
  <div className="qcard__body">
   <p className="qcard__top"><span className="od-fill"><b dir="auto">{asker}</b> {t(assistant?'questionAssistantAsks':'questionAsks')}</span><span className="qcard__time num">{workDate(question.asked_at,{month:'short'},now)}{days>0&&` · ${t(...counted('questionDays',days) as [string,number])}`}</span></p>
   {question.changed&&<p className="qcard__changed" role={unsent?'alert':undefined} dir="auto">{t(unsent?'questionRewordedUnsent':'questionReworded')} <bdi>{question.changed}</bdi></p>}
   <div className="qcard__words" dir={dir}>
    <h2 className="qcard__q" dir="auto">{question.question}</h2>
    {question.facts.map((fact,at)=><p key={at} className="qcard__fact" dir="auto">{fact}</p>)}
    <p className="qcard__pick"><bdi className="qcard__label">{t('questionPick')}</bdi> <bdi>{pickSaid(question)}</bdi></p>
    <p className="qcard__end"><bdi><span className="qcard__label">{t('questionWithout')}</span> {withoutAnswer(question)}</bdi></p>
   </div>
   {question.held&&<p className="qcard__changed"><bdi>{t('questionHeld',`\u2068${question.held}\u2069`)}</bdi></p>}
   {writing&&!question.held&&<div className="qcard__write"><textarea ref={field} className="set-textarea" dir="auto" rows={3} value={words} aria-label={t('questionYourAnswer')} placeholder={t('questionYourAnswer')} onChange={event=>setWords(event.target.value)}
     onKeyDown={event=>{ if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)) { event.preventDefault(); send(words); } }}/>
    <div className="qcard__acts"><button type="button" className="btn btn--primary btn--sm" disabled={busy||!words.trim()} onClick={()=>send(words)}>{t('send')}</button><button type="button" className="btn btn--sm qcard__quiet" disabled={busy} onClick={()=>setWriting(false)}>{t('cancel')}</button></div></div>}
   <div className="qcard__acts">
    {may&&question.held&&<button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={()=>send(question.held!)}>{t('questionSendAgain')}</button>}
    {may&&!question.held&&!writing&&<>{answers.map((answer,at)=><button key={answer} type="button" className={`btn btn--sm ${at?'btn--secondary':'btn--primary'}`} aria-busy={sending===answer} disabled={busy} dir="auto" onClick={()=>send(answer)}>{answer}</button>)}
     <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={()=>setWriting(true)}>{t('questionInWords')}</button></>}
    {puttable&&<button type="button" className="btn btn--sm qcard__quiet" disabled={busy} onClick={later}>{t('questionTomorrow')}</button>}
    {chat&&<Link className="btn btn--sm qcard__quiet" href={chat}>{t('questionOpenChat')}</Link>}
   </div>
   {!may&&<p className="qcard__note">{t('questionViewer')}</p>}
   {error&&<p className="qcard__error" role="alert"><ShellIcon name="alert"/> {error}</p>}
  </div>
 </article>;
}
