import { ReaderTime } from '@/app/agent-made';
import { counted } from '@/lib/i18n.mjs';
import type { I18n } from '@/lib/i18n.mjs';
import Link from '@/lib/link';
import { outwardLine, plainName, type OutwardEntry } from '@/lib/log-outside-entry';
import { WhoFace } from './entries';
import { PageIcon } from './icons';

const places: Record<string, [string, string]> = { chat: ['logOutsideInChat', 'logOutsideOpenChat'], team: ['logOutsideInTeam', 'logOutsideOpenTeam'],
 task: ['logOutsideInTask', 'logOutsideOpenTask'], routine: ['logOutsideInRoutine', 'logOutsideOpenRoutine'] };
const yeses: Record<string, string> = { message: 'logOutsideYesMessage', request: 'logOutsideYesRequest', standing: 'logOutsideYesStanding' };

function Value({field,t}:{field:OutwardEntry['fields'][number],t:I18n['t']}) {
 if(field.chars!==undefined) return <>{t(...counted('logOutsideWords',field.chars))}</>;
 if(field.hidden) return <>{t('logOutsideHidden')}</>;
 return <>{field.before!==undefined&&<><span className="sr-only">{t('logFrom')}</span><span className="lg-val lg-val--old" dir="auto">{field.before}</span>{field.after!==undefined&&<><PageIcon name="arrow" className="lg-arrow"/><span className="sr-only">{t('logTo')}</span></>}</>}
  {field.after!==undefined&&<span className="lg-val" dir="auto">{field.after}</span>}</>;
}

/** One act of an Agent outside gtmworks (#5939): a sentence that opens its details, drawn from plain data alone. */
export function OutwardRow({entry,t}:{entry:OutwardEntry,t:I18n['t']}) {
 const {who,target,fields,amount,why,link,place,open}=entry;
 const sentence=<><b className="lg-name"><bdi>{who.name||t('logOutsideGone')}</bdi></b> <span className="lg-act">{t(outwardLine(entry),entry.app)}</span></>;
 const when=<ReaderTime at={entry.at} className="lg-time num"/>;
 if(entry.state==='missing') return <><WhoFace who={who}/><div className="lg-body"><p className="lg-line">{sentence}</p><p className="lg-meta">{when}</p></div></>;
 return <>
  <WhoFace who={who}/>
  <details className="lg-body lg-out">
   <summary><span className="lg-line">{sentence}</span><span className="lg-meta">{when}<span className="lg-out__more">{t('logOutsideDetails')}<PageIcon name="down"/></span></span></summary>
   <dl className="lg-out__facts">
    <div><dt>{t('logOutsideTool')}</dt><dd><bdi>{plainName(entry.tool)}</bdi></dd></div>
    {target&&<div><dt>{t('logOutsideTarget')}</dt><dd dir="auto">{target.replace(/^[a-z]\w*(?= )/i,plainName)}</dd></div>}
    {fields.map((field,at)=><div key={at}><dt><bdi>{plainName(field.name)}</bdi></dt><dd className="lg-change"><Value field={field} t={t}/></dd></div>)}
    {amount&&<div><dt>{t('logOutsideAmount')}</dt><dd><bdi>{[amount.value,amount.currency].filter(Boolean).join(' ')}</bdi></dd></div>}
    {why&&<div><dt>{t(entry.state==='refused'?'logOutsideRule':'logOutsideWhy')}</dt><dd dir="auto">{why}</dd></div>}
    <div><dt>{t('logOutsideYes')}</dt><dd>{t(yeses[entry.yes]??'logOutsideYesNobody')}</dd></div>
    {places[place]&&<div><dt>{t('logOutsideWhere')}</dt><dd>{t(places[place][0])}{open&&<> · <Link href={open}>{t(places[place][1])}</Link></>}</dd></div>}
    {link&&<div><dt>{t('logOutsideSee')}</dt><dd><a href={link} target="_blank" rel="noopener noreferrer"><bdi>{t('logOutsideOpenIn',entry.app)}</bdi> <PageIcon name="external"/></a></dd></div>}
   </dl>
  </details>
 </>;
}
