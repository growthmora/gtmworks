'use client';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import Link from '@/lib/link';
import { askerName, endSaid, type Question } from '@/lib/agent-questions/words.mjs';
import { useI18n } from '@/lib/i18n-client';
import { readOrder } from '@/lib/read-order';
import { TryAgain } from '@/app/try-again';

// The question an Agent left for a person in a turn (#5559, ADR 0103), at the end of its reply: what it asks, and that it waits, the
// same one that stands whole in that person's Inbox. The chat's record holds its id alone: its words and how it stands are the
// database's, read for whoever reads this chat, so a question written anew or answered elsewhere reads so here too.
type Left=Question&{mine:boolean,person:string};
type Told=Left|'none'|'failed';
const readEvery=5000;
// One read for all the cards a Company's chat draws, however many replies left one, and again while one of them still waits.
const told=new Map<string,Told>(); const drawn=new Map<string,Set<()=>void>>(); let asked=false; let timer:ReturnType<typeof setInterval>|undefined;
const waits=(key:string)=>{ const one=told.get(key); return !one||one==='failed'||one!=='none'&&one.state==='open'; };
const reads=readOrder();
// Every card that still waits is asked for at once, so the newest answer is the whole of it.
const read=()=>reads.ask(async()=>{
 const companies=new Map<string,number[]>(); for(const key of [...drawn.keys()].filter(waits)) { const [company,id]=key.split(' '); companies.set(company,[...companies.get(company)??[],Number(id)]); }
 const answered=new Map<string,Told>();
 await Promise.all([...companies].map(async([company,ids])=>{ for(let at=0;at<ids.length;at+=100) {
  const some=ids.slice(at,at+100);
  const found=await fetch(`/api/agent-questions?company=${encodeURIComponent(company)}&ids=${some.join(',')}`,{cache:'no-store'}).then(async response=>response.ok?(await response.json() as {questions:Left[]}).questions:null,()=>null);
  for(const id of some) { const key=`${company} ${id}`; answered.set(key,found?found.find(one=>one.id===id)??'none':told.get(key)??'failed'); }
 } }));
 return answered;
},answered=>answered?.forEach((next,key)=>{ if(drawn.has(key)&&JSON.stringify(next)!==JSON.stringify(told.get(key))) { told.set(key,next); drawn.get(key)?.forEach(tell=>tell()); } }));
const look=()=>{ if(document.visibilityState==='visible'&&[...drawn.keys()].some(waits)) void read(); };
function follow(key:string,tell:()=>void) {
 const those=drawn.get(key)??new Set(); drawn.set(key,those.add(tell));
 // The replies of one drawing ask together.
 if(!asked) { asked=true; queueMicrotask(()=>{ asked=false; void read(); }); }
 if(!timer) { timer=setInterval(look,readEvery); document.addEventListener('visibilitychange',look); }
 return ()=>{ those.delete(tell); if(!those.size) { drawn.delete(key); told.delete(key); } if(!drawn.size) { clearInterval(timer); timer=undefined; document.removeEventListener('visibilitychange',look); } };
}
function useLeft(company:string,id:number) {
 const key=`${company} ${id}`; const subscribe=useCallback((tell:()=>void)=>follow(key,tell),[key]);
 return useSyncExternalStore(subscribe,()=>told.get(key),()=>undefined);
}
function QuestionLeft({id,company,slug,times}:{id:number,company:string,slug:string,times:number}) {
 const {t}=useI18n(); const left=useLeft(company,id);
 // A Turn that wrote the question anew brings its new words at once.
 useEffect(()=>{ if(told.has(`${company} ${id}`)) void read(); },[company,id,times]);
 if(!left||left==='none') return null;
 if(left==='failed') return <p className="qleft" role="status"><span>{t('questionChatFailed')}</span> <TryAgain again={()=>void read()}/></p>;
 const open=left.state==='open';
 const head=open?left.mine?<>{t('questionWaitsYou')} · <Link className="qleft__in" href={`/c/${slug}/approvals`}>{t('questionAlsoInbox')}</Link></>:t('questionWaitsPerson',`\u2068${left.person}\u2069`)
  // What another person said in a chat of their own, and why it was taken back there, is not told here.
  :left.mine||left.state==='closed'?endSaid(left):left.state==='withdrawn'?t('questionWithdrawnBy',`\u2068${askerName(left)}\u2069`)
  :left.answer?t('questionAnsweredBy',`\u2068${left.person}\u2069`,`\u2068${left.answer}\u2069`):t('questionAnsweredElsewhere',`\u2068${left.person}\u2069`);
 return <section className={`qleft${open?' is-open':''}`} data-question={id} aria-label={left.question}><p className="qleft__head" role="status">{head}</p><p className="qleft__q" dir="auto">{left.question}</p></section>;
}
/** The questions the Steps of a turn left or wrote anew, one card each. */
export function QuestionsLeft({steps,company,slug}:{steps?:{question?:number}[],company:string,slug:string}) {
 const written=new Map<number,number>(); for(const {question} of steps??[]) if(question) written.set(question,(written.get(question)??0)+1);
 return written.size?<div className="tcards">{[...written].map(([id,times])=><QuestionLeft key={id} id={id} company={company} slug={slug} times={times}/>)}</div>:null;
}
