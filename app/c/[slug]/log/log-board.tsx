'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { compareNames } from '@/lib/arabic-search.mjs';
import { logEmptyNote } from '@/lib/activity-log.mjs';
import { LogDays, LogFilters, type LogFilterState } from './log-client';
import { LogEntry } from './entries';
import { PageIcon } from './icons';
import { LogEmpty } from './parts';
import type { LogRest } from './screen-read';

/** Choices of the Who list, by name. */
const byLabel=<T extends {label:string},>(options:T[])=>[...options].sort((a,b)=>compareNames(a.label,b.label));

/** The Activity log under its head: the filters, the rows by day and the way to the older ones, from the screen's read. */
export function LogBoard({slug,me,role,filter,below,log}:{slug:string,me:string,role:string,filter:LogFilterState,below:boolean,log:LogRest}) {
 const {t}=useI18n(); const {entries,next}=log;
 const person=(one:LogRest['people'][number])=>({value:`p:${one.id}`,label:one.name||t('logSomeone')});
 // Every filter stays in the address, on an older page as on the newest (#3370).
 const pageLink=(cursor:string|null)=>{
  const {who,kind,period,from,to,zone}=filter; const address=new URLSearchParams();
  if(who!=='all') address.set('who',who); if(kind!=='all') address.set('kind',kind);
  if(from&&to) { address.set('from',from); address.set('to',to); } else if(period!=='all') address.set('period',period);
  if(zone) address.set('tz',zone);
  if(cursor) address.set('before',cursor); return `/c/${slug}/log${address.size?`?${address}`:''}`; };
 return <>
  {/* Everything about each Agent, what anyone did to it too (#3284), as its details panel lists it and opens here. */}
  <LogFilters slug={slug} filters={filter} people={byLabel(log.people.map(person))} former={log.former.map(person)}
   agents={byLabel(log.agents.map(agent=>({value:`a:${agent.id}`,label:agent.name})))}
   about={byLabel(log.agents.map(agent=>({value:`t:${agent.id}`,label:t('logAboutAgent',agent.name)})))} count={log.count}/>
  <div className="lgp-body">
   {entries.length?<LogDays items={entries.map(entry=>({id:entry.id,at:entry.at,node:<LogEntry entry={entry} me={me} t={t} slug={slug} role={role}/>}))}/>
    :<LogEmpty t={t} slug={slug} note={logEmptyNote({companyRows:log.total})}/>}
   {(next||below)&&<nav className="lg-pages" aria-label={t('logPages')}>
    <p className="lg-more">{below?t(...counted('logShowingOlder',entries.length)):t('logShowing',entries.length)}</p>
    {below&&<Link className="btn btn--secondary btn--sm" href={pageLink(null)}>{t('logNewest')}</Link>}
    {next&&<Link className="btn btn--secondary btn--sm lg-older" rel="next" href={pageLink(next)}>{t('logOlder')}</Link>}
   </nav>}
   <p className="lg-forever"><PageIcon name="lock"/><span>{t('logForever')}</span></p>
  </div>
 </>;
}
