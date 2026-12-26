import { AgentFace } from '@/components/agent-face';
import type { LogRow } from '@/lib/activity-log.mjs';
import { entryLine, whoOf, type LiveRoutines, type LogPeople, type SeenTasks, type Who } from '@/lib/activity-log-read';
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

export const quote=(text:string)=>`“${text}”`;

// The page a row's quoted object opens (#2066): a learned or improved Skill's page, for a reader whose Role may read it.
const skillHrefOf=(skill:{agent:string,name:string}|undefined,slug?:string,role?:string)=>
 skill&&slug&&role?learningSkillHref(slug,role,skill):undefined;
// What the row is about opens its page (#3370): an App, a Routine, an Agent's settings, a Member or a Task. The Agent's name sits
// inside the act's own words for a setting, so that one occurrence becomes the link; every other row links its object.
function ActText({line,href}:{line:ReturnType<typeof entryLine>,href?:string}) {
 const text=line.link?.inAct;
 const at=href&&text?line.act.indexOf(text):-1;
 return at<0?<>{line.act}</>:<>{line.act.slice(0,at)}<Link href={href!}>{text}</Link>{line.act.slice(at+text!.length)}</>;
}

export function FeedText({row,people,t,slug,role,routines}:{row:LogRow,people:LogPeople,t:I18n['t'],slug?:string,role?:string,routines?:LiveRoutines}) {
 const who=whoOf(row,people,t); const line=entryLine(row,people,t,routines);
 const href=skillHrefOf(line.skill,slug,role)??activityLogHref(slug??'',role??'',line.link);
 const objHref=line.link?.inAct?undefined:href;
 return <><b><bdi>{who.name}</bdi></b> <ActText line={line} href={line.link?.inAct?href:undefined}/>{line.obj&&<> <bdi>{objHref?<Link href={objHref}>{quote(line.obj)}</Link>:quote(line.obj)}</bdi></>}{line.to&&<>: <bdi>{line.to}</bdi></>}</>;
}

// A Member's note on an old Card (#22) is its text, as it was written: the old board is switched off (#846), so it is
// no longer edited here.
export function LogEntry({row,people,me,t,faceSize,slug,role,routines,tasks}:{row:LogRow,people:LogPeople,me:string,t:I18n['t'],faceSize?:number,slug?:string,role?:string,routines?:LiveRoutines,tasks?:SeenTasks}) {
 const who=whoOf(row,people,t);
 const line=entryLine(row,people,t,routines,tasks);
 const href=skillHrefOf(line.skill,slug,role)??activityLogHref(slug??'',role??'',line.link);
 const objHref=line.link?.inAct?undefined:href;
 const note=line.note??(row.actor_kind==='person'&&row.body?row.body:null);
 return <>
  <WhoFace who={who} size={faceSize}/>
  <div className="lg-body">
   <p className="lg-line"><b className="lg-name"><bdi>{who.name}</bdi></b>{who.id===me&&<> <span className="lg-you">{t('logYou')}</span></>} <span className="lg-act"><ActText line={line} href={line.link?.inAct?href:undefined}/></span>{line.obj&&<> <span className="lg-obj"><bdi>{objHref?<Link href={objHref}>{quote(line.obj)}</Link>:quote(line.obj)}</bdi></span></>}</p>
   {line.to!=null&&<p className="lg-change">{line.from!=null&&<><span className="sr-only">{t('logFrom')}</span><span className="lg-val lg-val--old" dir="auto">{line.from}</span><PageIcon name="arrow" className="lg-arrow"/><span className="sr-only">{t('logTo')}</span></>}<span className="lg-val" dir="auto">{line.to}</span></p>}
   {line.auto&&<p className="lg-auto">{t(line.auto)}</p>}
   {row.action==='company_knowledge_changed'&&row.knowledge&&(row.knowledge==='older'
    ?<p className="lg-knowledge lg-knowledge--older">{t('logKnowledgeOlder')}</p>
    :<div className="lg-knowledge">
      <div className="lg-knowledge__side"><span className="lg-knowledge__h">{t('logKnowledgeBefore')}</span><pre className="lg-knowledge__t" dir="auto">{row.knowledge.old||t('logKnowledgeEmpty')}</pre></div>
      <div className="lg-knowledge__side"><span className="lg-knowledge__h">{t('logKnowledgeAfter')}</span><pre className="lg-knowledge__t" dir="auto">{row.knowledge.new||t('logKnowledgeEmpty')}</pre></div>
     </div>)}
   {note!=null&&<p className="lg-note" dir="auto">{note}</p>}<p className="lg-meta"><ReaderTime at={row.created_at} className="lg-time num"/>{row.via&&<span className="lg-via" data-via={row.via} dir="auto">{t('logVia',row.via)}</span>}</p>
  </div>
 </>;
}
