'use client';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from '@/lib/link';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { toast } from '@/app/toast';
import { useSidebarRefresh } from '@/app/sidebar-live';
import { boardQuery, type BoardCard } from '@/app/board-read';
import { cardAddress } from '@/app/board-card';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { captionFor, checkPost } from '@/lib/studio/check.mjs';
import { postName } from '@/lib/studio/posts.mjs';
import { waitingPlace } from '@/lib/board-columns.mjs';
import { awayFrom, deckOf, type Decision, type Row } from '@/lib/today.mjs';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { ChannelIcon } from '../studio/channel-icon';
import { Findings } from '../studio/checked-text';
import { AskChanges, Maker } from '../studio/marks';
import { Preview, Thumb } from '../studio/previews';
import { actOnPost, type Held } from '../studio/store';
import type { Studio } from '../studio/studio';
import { w as studioWord, type Word as StudioWord } from '../studio/words';
import { locale, w, type Word } from './words';

// What needs the reader (lab), one thing at a time and whole: the post as people will see it, or what an Agent handed in or
// asks, with the few things that can be done about it. A decision takes the card away and the next is there; Later puts it
// last. On a phone a swipe does the same, and on a computer A, C, E and L.
const Words=dynamic(()=>import('../card-description').then(one=>one.CardDescription));
type Way='yes'|'no'|'later';
type Shared={studio:Studio,now:number,onOpen:(id:string)=>void,onMake:(day:string|null)=>void};
export const clock=(at:string,zone:string)=>new Intl.DateTimeFormat(locale,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:zone}).format(new Date(at));
export const away=(at:string,now:number)=>new Intl.RelativeTimeFormat(locale,{numeric:'auto'}).format(...awayFrom(at,now));
const typing=(event:KeyboardEvent)=>event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||event.isComposing||!!document.querySelector('dialog[open],[aria-modal="true"],[role="menu"]')||!!(event.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]');

export function Deck({studio,posts,tasks,rows,now,tasksFailed,reread,onOpen,onMake,clear}:Shared&{posts:Held[],tasks:BoardCard[]|undefined,rows:Row[],tasksFailed:boolean,reread:()=>void,clear:ReactNode}) {
 const {company,slug}=studio;
 const [later,setLater]=useState<string[]>([]), [decided,setDecided]=useState<ReadonlySet<string>>(new Set()), [front,setFront]=useState<string|null>(null), [leaving,setLeaving]=useState<{one:Decision,way:Way}|null>(null), [asking,setAsking]=useState<Decision|null>(null), [said,setSaid]=useState('');
 const all=useMemo(()=>deckOf({posts,tasks:tasks??[],rows,reader:studio,now,later}),[posts,tasks,rows,studio,now,later]);
 // A decision keeps its card away only until the board or the store has caught up: a Task that asks again is there again.
 if([...decided].some(key=>!all.some(one=>one.key===key))) setDecided(new Set([...decided].filter(key=>all.some(one=>one.key===key))));
 const deck=all.filter(one=>!decided.has(one.key)), recount=useSidebarRefresh();
 const top=deck.find(one=>one.key===front)??deck[0], left=deck.length;
 const taken=(one:Decision,way:Way)=>{ setLeaving({one,way}); setFront(null); setDecided(was=>new Set(was).add(one.key)); };
 const back=(one:Decision)=>{ setDecided(was=>{ const next=new Set(was); next.delete(one.key); return next; }); setFront(one.key); setLeaving(null); };
 const putOff=(one:Decision)=>{ if(left<2) return; setLeaving({one,way:'later'}); setLater(was=>[...was.filter(key=>key!==one.key),one.key]); setFront(null); };
 async function onPost(one:Extract<Decision,{post:unknown}>,act:'approve'|'changes',note?:string) {
  taken(one,act==='approve'?'yes':'no'); let handed:string|undefined;
  const refused=await actOnPost(company,one.post.id,act,{note,handed:agent=>{ handed=studio.agents.find(held=>held.id===agent)?.name; }});
  if(refused) { back(one); toast(w(refused==='changed'?'refusedChanged':refused==='notAllowed'?'refusedRole':refused==='postMoved'?'refusedMoved':'refused'),{icon:'alert'}); return; }
  recount?.(); setSaid(w(act==='approve'?'saidApproved':'saidChanges',left-1));
  if(act==='approve') toast(w('toastApproved'),{action:{label:w('undo'),run:()=>void actOnPost(company,one.post.id,'back').then(async no=>{ if(!no) await actOnPost(company,one.post.id,'send'); back(one); recount?.(); toast(w(no?'refused':'undone'),{icon:no?'alert':'check'}); })}});
  else toast(handed?studioWord('toastChangesAgent',handed):w('toastSentBack'),{icon:handed?'spark':'check'});
 }
 async function onTask(one:Extract<Decision,{task:unknown}>,path:string,body:object,done:string) {
  const board=one.task.board?.slug; taken(one,'action' in body&&body.action==='sendBack'?'no':'yes');
  const answer=await fetch(`/api/board/card/${path}?${boardQuery(company,board)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,card:one.task.id,...body})}).then(async sent=>({ok:sent.ok,error:sent.ok?null:(await sent.json().catch(()=>null) as {error?:string}|null)?.error}),()=>({ok:false,error:null}));
  reread();
  if(!answer.ok) { back(one); toast(w(/^cardNot(InReview|Asking|Stopped)$/.test(answer.error??'')?'refusedMoved':'refused'),{icon:'alert'}); return; }
  setSaid(w('saidDone',left-1)); toast(done);
 }
 const yes=(one:Decision)=>{ if(one.kind==='review') void onPost(one,'approve'); else if(one.kind==='due'||one.kind==='changes') onOpen(one.post.id); else if(one.kind==='task'&&one.ask==='review') void onTask(one,'review',{action:'pass'},w('toastPassed')); else if(one.kind==='task'&&one.ask==='failed') void onTask(one,'run',{action:'continue'},w('toastGoesOn',one.task.agent?.name??w('theAgent'))); };
 const no=(one:Decision)=>{ if(one.kind==='review'||one.kind==='task'&&one.ask==='review') setAsking(one); };
 const reach=useRef({top,yes,no,putOff}); useEffect(()=>{ reach.current={top,yes,no,putOff}; });
 useEffect(()=>{ const key=(event:KeyboardEvent)=>{ const {top:one,...acts}=reach.current; if(!one||typing(event)) return;
   const act=event.code==='KeyA'?one.kind==='review'&&checkPost(one.post.content,studio.kit).some(find=>find.level==='fix')?null:acts.yes:event.code==='KeyC'?acts.no:event.code==='KeyL'||event.code==='ArrowRight'?acts.putOff:null;
   if(act) { event.preventDefault(); act(one); }
   else if(event.code==='KeyE') { const open=document.querySelector<HTMLElement>('.td-card:not([aria-hidden]) [data-open]'); if(open) { event.preventDefault(); open.click(); } } };
  document.addEventListener('keydown',key); return ()=>document.removeEventListener('keydown',key); },[studio.kit]);
 const face=(one:Decision)=><Card one={one} studio={studio} now={now} onOpen={onOpen} onMake={onMake} more={left>1} onYes={()=>yes(one)} onNo={()=>no(one)} onLater={()=>putOff(one)} onAnswer={text=>one.kind==='task'&&void onTask(one,'comments',{body:text,answer:true},w('toastAnswered',one.task.agent?.name??w('theAgent')))}/>;
 return <section className="td-deck" aria-labelledby="td-deck"><div className="td-deck__h"><h2 id="td-deck">{w(left||tasks===undefined&&!tasksFailed?'deck':'clearViewer')}{left>0&&<b className="num">{left}</b>}</h2>
   {left>1&&<ul className="td-film" aria-label={w('deckOthers')}>{deck.map(one=>{ const name=nameOf(one,studio); return <li key={one.key}><button type="button" aria-pressed={one.key===top?.key} aria-label={w('deckShow',name)} title={name} onClick={()=>setFront(one.key)}><Small one={one} studio={studio}/></button></li>; })}</ul>}</div>
  <p className="sr-only" role="status">{said}</p>
  <div className="td-stack" data-deep={left>1||undefined}>
   {leaving&&<div className="td-leave" data-way={leaving.way} aria-hidden="true" inert onAnimationEnd={()=>setLeaving(null)}>{face(leaving.one)}</div>}
   {top?<Swipe key={top.key} on={top.kind==='review'||top.kind==='task'&&top.ask==='review'} onYes={()=>yes(top)} onNo={()=>no(top)}>{face(top)}</Swipe>:tasks===undefined&&!tasksFailed?<div className="td-card td-card--wait" aria-busy="true"><span className="sr-only">{w('deckReading')}</span></div>:clear}
  </div>
  {tasksFailed&&<p className="td-note" role="status"><ShellIcon name="alert"/>{w('deckTasksFailed')}</p>}
  {asking&&<AskChanges onClose={()=>setAsking(null)} onSend={note=>{ const one=asking; setAsking(null); if(one.kind==='review') void onPost(one,'changes',note); else if(one.kind==='task') void onTask(one,'review',{action:'sendBack',reason:note},w('toastSentBack')); }}/>}
  <Link className="sr-only" href={`/c/${slug}/approvals`}>{w('asks_row')}</Link>
 </section>;
}

const nameOf=(one:Decision,studio:Studio)=>one.kind==='task'?one.task.title:one.kind==='row'?one.row.title||w('asks_row'):postName(one.post.content)||w('untitled')+(studio?'':'');
function Small({one,studio}:{one:Decision,studio:Studio}) {
 return one.kind==='task'?one.task.agent?<AgentFace agent={one.task.agent.id} size={24}/>:<ShellIcon name="board"/>:one.kind==='row'?<ShellIcon name="inbox"/>:<Thumb content={one.post.content} kit={studio.kit} company={studio.company} name={studio.name}/>;
}

/** The card under a finger: right to approve, left to ask for changes, let go short of it and it comes back. */
function Swipe({on,onYes,onNo,children}:{on:boolean,onYes:()=>void,onNo:()=>void,children:ReactNode}) {
 const from=useRef<{x:number,y:number,id:number,held:boolean}|null>(null); const [by,setBy]=useState(0); const far=110;
 const down=(event:ReactPointer)=>{ if(on&&event.pointerType!=='mouse'&&!(event.target as HTMLElement).closest('button,a,textarea,input')) from.current={x:event.clientX,y:event.clientY,id:event.pointerId,held:false}; };
 const move=(event:ReactPointer<HTMLDivElement>)=>{ const at=from.current; if(!at||at.id!==event.pointerId) return; const x=event.clientX-at.x, y=event.clientY-at.y;
  if(!at.held) { if(Math.abs(y)>10&&Math.abs(y)>Math.abs(x)) { from.current=null; return; } if(Math.abs(x)<10) return; at.held=true; event.currentTarget.setPointerCapture(event.pointerId); } setBy(x); };
 const up=()=>{ const held=from.current?.held; from.current=null; setBy(0); if(!held) return; if(by>far) onYes(); else if(by<-far) onNo(); };
 return <div className="td-swipe" data-held={by!==0||undefined} style={by?{transform:`translateX(${by}px) rotate(${by/40}deg)`}:undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{ from.current=null; setBy(0); }}>{children}
  {by!==0&&<span className="td-swipe__s" data-way={by>0?'yes':'no'} data-sure={Math.abs(by)>far||undefined} aria-hidden="true">{w(by>0?'approve':'changesShort')}</span>}</div>;
}

type Acts={onYes:()=>void,onNo:()=>void,onLater:()=>void,onAnswer:(text:string)=>void,more:boolean};
function Card({one,...props}:{one:Decision}&Shared&Acts) {
 return one.kind==='task'?<TaskCard one={one} {...props}/>:one.kind==='row'?<RowCard row={one.row} {...props}/>:<PostCard one={one} {...props}/>;
}
const Key=({of}:{of:'A'|'C'|'E'|'L'})=><kbd aria-hidden="true">{of}</kbd>;
const Later=({onLater,more}:Pick<Acts,'onLater'|'more'>)=>more?<button type="button" className="st-btn st-btn--quiet td-later" onClick={onLater}>{w('later')}<Key of="L"/></button>:null;
const Asks=({word,icon,tone='wait',onLater,more}:{word:Word,icon:ShellIconName,tone?:string}&Pick<Acts,'onLater'|'more'>)=><div className="td-asks" data-tone={tone}><ShellIcon name={icon}/><span>{w(word)}</span><Later onLater={onLater} more={more}/></div>;

function PostCard({one,studio,now,onOpen,onYes,onNo,onLater,more}:{one:Extract<Decision,{post:unknown}>}&Shared&Acts) {
 const {post,kind}=one, {kit,company,name,handle,zone}=studio, {content}=post, channel=content.channels[0]??'instagram';
 const words=captionFor(content,channel).trim(), findings=useMemo(()=>checkPost(content,kit),[content,kit]), fixes=findings.some(find=>find.level==='fix');
 const maker=post.agent?studio.agents.find(held=>held.id===post.agent)?.name:studio.people.find(held=>held.id===post.person)?.name;
 return <article className="td-card" data-kind={kind} aria-label={postName(content)||w('untitled')}>
  <div className="td-stage"><div className="td-stage__in"><Preview channel={channel} content={content} kit={kit} company={company} name={name} handle={handle}/></div></div>
  <div className="td-side"><Asks word={`asks_${kind}`} icon={kind==='due'?'send':kind==='changes'?'sendBackLtr':'needsReview'} onLater={onLater} more={more}/>
   <h3 dir="auto">{postName(content)||w('untitled')}</h3>
   <ul className="td-facts"><li><ShellIcon name="calendar"/>{post.at?<span>{w(kind==='due'?'wasOut':'out',clock(post.at,zone))} <span className="muted">{away(post.at,now)}</span></span>:<span>{w('outNoDay')}</span>}</li>
    <li><span className="td-on">{content.channels.map(on=><span key={on} title={studioWord(`channel_${on}` as StudioWord)}><ChannelIcon channel={on}/></span>)}</span><span>{content.channels.map(on=>studioWord(`channel_${on}` as StudioWord)).join(', ')}</span></li>
    {maker&&<li><Maker post={post} studio={studio} size={18}/><span dir="auto">{w('madeBy',maker)}</span></li>}</ul>
   {kind==='changes'&&post.note?<div className="td-said"><b>{w('note')}</b><p dir="auto">{post.note}</p></div>:<Findings findings={findings.slice(0,3)} value={content.caption} good={studioWord('checkGood')}/>}
   {words&&<p className="td-words" dir="auto">{words}</p>}
   <div className="td-acts">{kind==='due'?<button type="button" data-open className="st-btn st-btn--primary st-btn--lg" onClick={()=>onOpen(post.id)}><ShellIcon name="send"/>{w('publish')}</button>
    :kind==='changes'?<button type="button" data-open className="st-btn st-btn--primary st-btn--lg" onClick={()=>onOpen(post.id)}><ShellIcon name="pencil"/>{w('openWork')}<Key of="E"/></button>
    :fixes?<><button type="button" data-open className="st-btn st-btn--primary st-btn--lg" onClick={()=>onOpen(post.id)}><ShellIcon name="pencil"/>{w('fixFirst')}<Key of="E"/></button><button type="button" className="st-btn st-btn--lg" aria-label={w('changes')} onClick={onNo}>{w('changesShort')}<Key of="C"/></button><button type="button" className="st-btn st-btn--quiet st-btn--lg" onClick={onYes}>{w('approveAnyway')}</button></>
    :<><button type="button" className="st-btn st-btn--primary st-btn--lg" onClick={onYes}><ShellIcon name="check"/>{w('approve')}<Key of="A"/></button><button type="button" className="st-btn st-btn--lg" aria-label={w('changes')} onClick={onNo}>{w('changesShort')}<Key of="C"/></button><button type="button" data-open className="st-btn st-btn--quiet st-btn--lg" onClick={()=>onOpen(post.id)}>{w('open')}<Key of="E"/></button></>}</div></div></article>;
}

const readCards=new Map<string,CompanyCard>();
function TaskCard({one,studio,onYes,onNo,onLater,onAnswer,more}:{one:Extract<Decision,{task:unknown}>}&Shared&Acts) {
 const {task,ask,key}=one, {company,slug}=studio, board=task.board?.slug; const [held,setHeld]=useState<CompanyCard|'failed'|null>(()=>readCards.get(one.key)??null), [text,setText]=useState('');
 useEffect(()=>{ let on=true; void fetch(`/api/board/card?company=${company}&card=${encodeURIComponent(task.id)}&${boardQuery(company,board)}`).then(async answer=>{ const body=await answer.json() as {card?:CompanyCard}; if(answer.ok&&body.card) readCards.set(key,body.card); if(on) setHeld(answer.ok&&body.card?body.card:'failed'); }).catch(()=>{ if(on) setHeld('failed'); }); return ()=>{ on=false; }; },[company,task.id,board,key]);
 const who=task.agent?.name, words=held&&held!=='failed'?ask==='question'?held.question??held.description:ask==='review'?(held.review?.state==='requested'?held.review.text:null)||held.result||held.summary:held.summary||held.description:null;
 const send=()=>{ if(text.trim()) onAnswer(text.trim()); };
 return <article className="td-card" data-kind="task" aria-label={task.title}>
  <div className="td-stage"><div className="td-paper"><p className="td-paper__w">{task.agent&&<AgentFace agent={task.agent.id} size={28}/>}<b dir="auto">{who?w(ask==='question'?'taskFrom':ask==='review'?'taskDone':'taskStopped',who):w('taskNoAgent')}</b></p>
   {held===null?<p className="muted" aria-busy="true">{w('taskReading')}</p>:held==='failed'?<p className="muted">{w('taskUnread')}</p>:words?<Words body={words} c={key=>key}/>:<p className="muted">{w('taskNoWords')}</p>}</div></div>
  <div className="td-side"><Asks word={`asks_task_${ask}`} icon={ask==='question'?'ask':ask==='review'?'needsReview':'alert'} tone={ask==='failed'?'bad':'wait'} onLater={onLater} more={more}/><h3 dir="auto">{task.title}</h3>
   {ask==='question'&&studio.canWrite&&<textarea className="st-area" dir="auto" value={text} placeholder={w('answer')} aria-label={w('answer')} maxLength={8000} onChange={event=>setText(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)&&!event.nativeEvent.isComposing) { event.preventDefault(); send(); } }}/>}
   <div className="td-acts">{ask==='question'?<button type="button" className="st-btn st-btn--primary st-btn--lg" disabled={!text.trim()} onClick={send}><ShellIcon name="send"/>{w('answerSend')}</button>
     :ask==='review'?<><button type="button" className="st-btn st-btn--primary st-btn--lg" onClick={onYes}><ShellIcon name="check"/>{w('approve')}<Key of="A"/></button><button type="button" className="st-btn st-btn--lg" aria-label={w('changes')} onClick={onNo}>{w('changesShort')}<Key of="C"/></button></>
     :<button type="button" className="st-btn st-btn--primary st-btn--lg" onClick={onYes}><ShellIcon name="play"/>{w('tryAgain')}<Key of="A"/></button>}
    <Link data-open className="st-btn st-btn--quiet st-btn--lg" href={cardAddress(slug,task.id,board)}>{w('openTask')}<Key of="E"/></Link></div></div></article>;
}

function RowCard({row,studio,onLater,more}:{row:Row}&Shared&Acts) {
 const {slug}=studio, href=row.kind==='agent_key'?`${settingsHref(slug,'models')}#md-providers`:waitingPlace(slug,row)??`/c/${slug}/approvals`;
 return <article className="td-card" data-kind="row" aria-label={row.title}><div className="td-stage"><div className="td-paper"><p className="td-paper__w"><ShellIcon name="inbox"/><b dir="auto">{row.asked_by||row.title}</b></p>{row.body&&<p dir="auto">{row.body}</p>}</div></div>
  <div className="td-side"><Asks word="asks_row" icon="inbox" onLater={onLater} more={more}/><h3 dir="auto">{row.title}</h3><div className="td-acts"><Link data-open className="st-btn st-btn--primary st-btn--lg" href={href}>{w('rowOpen')}<Key of="E"/></Link></div></div></article>;
}
