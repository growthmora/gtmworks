import { AgentFace } from '@/components/agent-face';
import type { LogRow } from '@/lib/activity-log.mjs';
import { entryOf, type LiveRoutines, type LoggedEntry, type LogPeople, type SeenTasks, type Who } from '@/lib/activity-log-line';
import { quoted } from '@/lib/bidi';
import { i18n, type I18n } from '@/lib/i18n.mjs';
import Link from '@/lib/link';
import { ReaderTime } from '@/app/agent-made';
import { PageIcon, SystemMark } from './icons';
import { PersonFace } from '@/app/person-face';

export function WhoFace({who,size=28}:{who:Who,size?:number}) {
 if(who.kind==='system') return <SystemMark size={size}/>;
 if(who.face) return <span className="lg-face" aria-hidden="true"><AgentFace agent={who.face} name={who.name} size={size}/></span>;
 // A person's photo where they set one (#3418), else their initial.
 return <PersonFace person={who.id} name={who.name} size={size} className="lg-av"/>;
}

// The Agent's name sits inside the act's own words for a setting, so that one occurrence becomes the link; every other row
// links its object.
function ActText({entry:{act,linked}}:{entry:LoggedEntry}) {
 const at=linked?act.indexOf(linked.text):-1;
 return at<0?<>{act}</>:<>{act.slice(0,at)}<Link href={linked!.href}>{linked!.text}</Link>{act.slice(at+linked!.text.length)}</>;
}
const Obj=({obj}:{obj:NonNullable<LoggedEntry['obj']>})=>obj.href?<Link href={obj.href}>{quoted(obj.text)}</Link>:<>{quoted(obj.text)}</>;

/** One entry in a line, from what it says alone (lib/activity-log-line `entryOf`), which a screen's read answers (#5784). */
export const FeedLine=({entry}:{entry:LoggedEntry})=><><b><bdi>{entry.who.name}</bdi></b> <ActText entry={entry}/>{entry.obj&&<> <Obj obj={entry.obj}/></>}{entry.to&&<>: <bdi>{entry.to}</bdi></>}</>;
export const FeedText=({row,people,t,...of}:{row:LogRow,people:LogPeople,t:I18n['t'],slug?:string,role?:string,routines?:LiveRoutines})=><FeedLine entry={entryOf(row,people,t,of)}/>;

// A Member's note on an old Card (#22) is its text, as it was written: the old board is switched off (#846), so it is
// no longer edited here.
export function EntryBody({entry,faceSize}:{entry:LoggedEntry,faceSize?:number}) {
 const {t}=i18n(); const {who,obj,from,to,knowledge,note,via}=entry;
 return <>
  <WhoFace who={who} size={faceSize}/>
  <div className="lg-body">
   <p className="lg-line"><b className="lg-name"><bdi>{who.name}</bdi></b>{entry.you&&<> <span className="lg-you">{t('logYou')}</span></>} <span className="lg-act"><ActText entry={entry}/></span>{obj&&<> <span className="lg-obj"><Obj obj={obj}/></span></>}</p>
   {to!=null&&<p className="lg-change">{from!=null&&<><span className="sr-only">{t('logFrom')}</span><span className="lg-val lg-val--old" dir="auto">{from}</span><PageIcon name="arrow" className="lg-arrow"/><span className="sr-only">{t('logTo')}</span></>}<span className="lg-val" dir="auto">{to}</span></p>}
   {entry.auto&&<p className="lg-auto">{entry.auto}</p>}
   {knowledge&&(knowledge==='older'
    ?<p className="lg-knowledge lg-knowledge--older">{t('logKnowledgeOlder')}</p>
    :<div className="lg-knowledge">
      <div className="lg-knowledge__side"><span className="lg-knowledge__h">{t('logKnowledgeBefore')}</span><pre className="lg-knowledge__t" dir="auto">{knowledge.old||t('logKnowledgeEmpty')}</pre></div>
      <div className="lg-knowledge__side"><span className="lg-knowledge__h">{t('logKnowledgeAfter')}</span><pre className="lg-knowledge__t" dir="auto">{knowledge.new||t('logKnowledgeEmpty')}</pre></div>
     </div>)}
   {note!=null&&<p className="lg-note" dir="auto">{note}</p>}<p className="lg-meta"><ReaderTime at={entry.at} className="lg-time num"/>{via&&<span className="lg-via" data-via={via} dir="auto">{t('logVia',via)}</span>}</p>
  </div>
 </>;
}
export const LogEntry=({row,people,t,faceSize,...of}:{row:LogRow,people:LogPeople,me:string,t:I18n['t'],faceSize?:number,slug?:string,role?:string,routines?:LiveRoutines,tasks?:SeenTasks})=><EntryBody entry={entryOf(row,people,t,of)} faceSize={faceSize}/>;
