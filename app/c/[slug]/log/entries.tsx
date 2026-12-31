import { AgentFace } from '@/components/agent-face';
import { entryWords, type LogEntryData, type Who } from '@/lib/log-entry';
import { quoted } from '@/lib/bidi';
import type { I18n } from '@/lib/i18n.mjs';
import Link from '@/lib/link';
import { activityLogHref, learningSkillHref } from '@/lib/settings-sections.mjs';
import { ReaderTime } from '@/app/agent-made';
import { PageIcon, SystemMark } from './icons';
import { PersonFace } from '@/app/person-face';

export function WhoFace({who,size=28}:{who:Who,size?:number}) {
 if(who.kind==='system') return <SystemMark size={size}/>;
 if(who.face) return <span className="lg-face" aria-hidden="true"><AgentFace agent={who.face} name={who.name} size={size}/></span>;
 // A person's photo where they set one (#3418), else their initial.
 return <PersonFace person={who.id} name={who.name} size={size} className="lg-av"/>;
}

// The page a row's quoted object opens (#2066): a learned or improved Skill's page, for a reader whose Role may read it.
const skillHrefOf=(skill:{agent:string,name:string}|undefined,slug?:string,role?:string)=>
 skill&&slug&&role?learningSkillHref(slug,role,skill):undefined;
// What the row is about opens its page (#3370): an App, a Routine, an Agent's settings, a Member or a Task. The Agent's name sits
// inside the act's own words for a setting, so that one occurrence becomes the link; every other row links its object.
function ActText({act,text,href}:{act:string,text?:string,href?:string}) {
 const at=href&&text?act.indexOf(text):-1;
 return at<0?<>{act}</>:<>{act.slice(0,at)}<Link href={href!}>{text}</Link>{act.slice(at+text!.length)}</>;
}

// Where its row's words lead: the link of the act's own words, or of the object it names.
function placesOf(entry:LogEntryData,slug='',role='') {
 const href=skillHrefOf(entry.skill,slug,role)??activityLogHref(slug,role,entry.link);
 return entry.link?.inAct?{act:href}:{obj:href};
}

export function FeedText({entry,t,slug,role}:{entry:LogEntryData,t:I18n['t'],slug?:string,role?:string}) {
 const {act,to}=entryWords(entry,t); const href=placesOf(entry,slug,role);
 return <><b><bdi>{entry.who.name}</bdi></b> <ActText act={act} text={entry.link?.inAct} href={href.act}/>{entry.obj&&<> {href.obj?<Link href={href.obj}>{quoted(entry.obj)}</Link>:quoted(entry.obj)}</>}{to&&<>: <bdi>{to}</bdi></>}</>;
}

// A Member's note on an old Card (#22) is its text, as it was written: the old board is switched off (#846), so it is
// no longer edited here.
export function LogEntry({entry,me,t,faceSize,slug,role}:{entry:LogEntryData,me:string,t:I18n['t'],faceSize?:number,slug?:string,role?:string}) {
 const {who,obj,note,via,auto,knowledge}=entry; const {act,from,to}=entryWords(entry,t); const href=placesOf(entry,slug,role);
 return <>
  <WhoFace who={who} size={faceSize}/>
  <div className="lg-body">
   <p className="lg-line"><b className="lg-name"><bdi>{who.name}</bdi></b>{who.id===me&&<> <span className="lg-you">{t('logYou')}</span></>} <span className="lg-act"><ActText act={act} text={entry.link?.inAct} href={href.act}/></span>{obj&&<> <span className="lg-obj">{href.obj?<Link href={href.obj}>{quoted(obj)}</Link>:quoted(obj)}</span></>}</p>
   {to!=null&&<p className="lg-change">{from!=null&&<><span className="sr-only">{t('logFrom')}</span><span className="lg-val lg-val--old" dir="auto">{from}</span><PageIcon name="arrow" className="lg-arrow"/><span className="sr-only">{t('logTo')}</span></>}<span className="lg-val" dir="auto">{to}</span></p>}
   {auto&&<p className="lg-auto">{t(auto)}</p>}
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
