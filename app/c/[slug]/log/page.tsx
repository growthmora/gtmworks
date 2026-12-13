import '../../../log.css';
import { notFound, redirect } from 'next/navigation';
import Link from '@/lib/link';
import { getI18n } from '@/lib/i18n-server';
import { supabase } from '@/lib/supabase';
import { companyReader } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { logEmptyNote, parseBefore, parseWho, whoValue } from '@/lib/activity-log.mjs';
import { logPeople, readLogPage } from '@/lib/activity-log-read';
import { LogDays, LogFilters } from './log-client';
import { LogEntry } from './entries';
import { PageIcon } from './icons';
import { LogEmpty } from './parts';
import { counted } from '@/lib/i18n.mjs';

// The Company's Activity log (#11, design-reference: renderLogPage): every change, newest first, filtered by who did
// it. Read with the signed-in person's session, so the database shows only their own Company's rows.
export default async function ActivityLogPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{who?:string,before?:string}>}) {
 const {t,language}=await getI18n(); const {slug}=await params; const query=await searchParams;
 const db=await supabase(); const reader=await companyReader(slug);
 // Signing in comes back to the same filters.
 const filters=new URLSearchParams(Object.entries(query).filter((entry):entry is [string,string]=>typeof entry[1]==='string'));
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/log${filters.size?`?${filters}`:''}`)}`);
 const {user,company,role}=reader;
 if(!company) notFound();
 const who=parseWho(query.who); const before=parseBefore(query.before);
 const {entries,count:n,total,older,next:olderCursor}=await readLogPage(db,company.id,who,before);
 const people=await logPeople(db,company.id);
 const live=people.members.filter(member=>!member.removed_at);
 const peopleOptions=live.map(member=>({value:`p:${member.person_id}`,label:member.people?.name||t('logSomeone')}));
 const agentOptions=people.agents.map(agent=>({value:`a:${agent.id}`,label:agent.name}));
 // Everything about each Agent, what anyone did to it too (#3284), as its details panel lists it and opens here.
 const aboutOptions=people.agents.map(agent=>({value:`t:${agent.id}`,label:t('logAboutAgent',agent.name)}));
 const filter=whoValue(who);
 const pageLink=(cursor:string|null)=>{ const next=new URLSearchParams(); if(filter!=='all') next.set('who',filter); if(cursor) next.set('before',cursor); return `/c/${slug}/log${next.size?`?${next}`:''}`; };
 return <Page title={t('activityLog')}>
  <main className="log-page">
   <div className="lgp">
    <header className="page-head"><div className="od-field"><h1 className="page-title">{t('activityLog')}</h1><p className="page-sub"><bdi>{t('logSub',company.name)}</bdi></p></div></header>
    <LogFilters slug={slug} who={filter} people={peopleOptions} agents={agentOptions} about={aboutOptions} count={n}/>
    <div className="lgp-body">
     {entries.length?<LogDays items={entries.map(row=>({id:row.id,at:row.created_at,node:<LogEntry row={row} people={people} me={user.id} t={t} language={language} slug={slug} role={role}/>}))}/>
      :<LogEmpty t={t} slug={slug} note={logEmptyNote({companyRows:total})}/>}
     {(older||before)&&<nav className="lg-pages" aria-label={t('logPages')}>
      <p className="lg-more">{before?t(...counted('logShowingOlder',entries.length)):t('logShowing',entries.length)}</p>
      {before&&<Link className="btn btn--secondary btn--sm" href={pageLink(null)}>{t('logNewest')}</Link>}
      {older&&<Link className="btn btn--secondary btn--sm lg-older" rel="next" href={pageLink(olderCursor)}>{t('logOlder')}</Link>}
     </nav>}
     <p className="lg-forever"><PageIcon name="lock"/><span>{t('logForever')}</span></p>
    </div>
   </div>
  </main>
 </Page>;
}
