import { AgentFace } from '@/components/agent-face';
import type { EntrySaid, FeedSaid, Who } from '@/lib/activity-log-read';
import { quoted } from '@/lib/bidi';
import type { I18n } from '@/lib/i18n.mjs';
import Link from '@/lib/link';
import { ReaderTime } from '@/app/agent-made';
import { PageIcon, SystemMark } from './icons';
import { PersonFace } from '@/app/person-face';

// A line of the log drawn from what it says (lib/activity-log-read.ts entrySaid), on the server or in the browser (#5787).
export function WhoFace({who,size=28}:{who:Omit<Who,'face'>&{face?:string|null},size?:number}) {
 if(who.kind==='system') return <SystemMark size={size}/>;
 if(who.face) return <span className="lg-face" aria-hidden="true"><AgentFace agent={who.face} name={who.name} size={size}/></span>;
 // A person's photo where they set one (#3418), else their initial.
 return <PersonFace person={who.id} name={who.name} size={size} className="lg-av"/>;
}

// An Agent's name sits inside the act's own words for a setting, so that one occurrence becomes the link; every other row
// links its object.
function ActText({act,inAct,href}:Pick<EntrySaid,'act'|'inAct'|'href'>) {
 const at=href&&inAct?act.indexOf(inAct):-1;
 return at<0?<>{act}</>:<>{act.slice(0,at)}<Link href={href!}>{inAct}</Link>{act.slice(at+inAct!.length)}</>;
}
const ObjText=({obj,inAct,href}:Pick<EntrySaid,'obj'|'inAct'|'href'>)=>href&&!inAct?<Link href={href}>{quoted(obj!)}</Link>:quoted(obj!);

/** One row of a feed: who did what, in a sentence. */
export const FeedDrawn=({said}:{said:FeedSaid})=>
 <><b><bdi>{said.by}</bdi></b> <ActText {...said}/>{said.obj&&<> <ObjText {...said}/></>}{said.to&&<>: <bdi>{said.to}</bdi></>}</>;

/** One row of the log, with its face, its change and its note. */
export function EntryDrawn({said,me,t,faceSize}:{said:EntrySaid,me:string,t:I18n['t'],faceSize?:number}) {
 const {who,obj,from,to,auto,knowledge,note,via,at}=said;
 return <>
  <WhoFace who={who} size={faceSize}/>
  <div className="lg-body">
   <p className="lg-line"><b className="lg-name"><bdi>{who.name}</bdi></b>{who.id===me&&<> <span className="lg-you">{t('logYou')}</span></>} <span className="lg-act"><ActText {...said}/></span>{obj&&<> <span className="lg-obj"><ObjText {...said}/></span></>}</p>
   {to!=null&&<p className="lg-change">{from!=null&&<><span className="sr-only">{t('logFrom')}</span><span className="lg-val lg-val--old" dir="auto">{from}</span><PageIcon name="arrow" className="lg-arrow"/><span className="sr-only">{t('logTo')}</span></>}<span className="lg-val" dir="auto">{to}</span></p>}
   {auto&&<p className="lg-auto">{t(auto)}</p>}
   {knowledge&&(knowledge==='older'
    ?<p className="lg-knowledge lg-knowledge--older">{t('logKnowledgeOlder')}</p>
    :<div className="lg-knowledge">
      <div className="lg-knowledge__side"><span className="lg-knowledge__h">{t('logKnowledgeBefore')}</span><pre className="lg-knowledge__t" dir="auto">{knowledge.old||t('logKnowledgeEmpty')}</pre></div>
      <div className="lg-knowledge__side"><span className="lg-knowledge__h">{t('logKnowledgeAfter')}</span><pre className="lg-knowledge__t" dir="auto">{knowledge.new||t('logKnowledgeEmpty')}</pre></div>
     </div>)}
   {note!=null&&<p className="lg-note" dir="auto">{note}</p>}<p className="lg-meta"><ReaderTime at={at} className="lg-time num"/>{via&&<span className="lg-via" data-via={via} dir="auto">{t('logVia',via)}</span>}</p>
  </div>
 </>;
}
