import { notFound, redirect } from 'next/navigation';
import { after } from 'next/server';
import { headers } from 'next/headers';
import { settingsRenderKind } from '@/lib/diagnostics.mjs';
import { logSettingsOpen, markSettingsOpen, startSettingsOpen } from '@/lib/settings-open-timing';
import { supabase } from '@/lib/supabase';
import { companyOf, companyReader, removedHref } from '@/lib/company-reader';
import SettingsPage from './settings-page';
import { companyLooks } from '@/lib/agent-looks';
import { LooksProvider } from '@/lib/agent-looks-client';
import { changeAgentLook, resetAgentLook } from './agent-look-actions';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { legacyAgentHref } from '@/lib/agent-page.mjs';

export type SettingsQuery = Parameters<typeof SettingsPage>[0]['query'];

// Settings, a page of the Company's frame (#3812; app/c/[slug]/settings), read with the reader's own session. A Company
// they cannot read is not found. It reads the Company's looks for its own faces once (#697); the Shell the Company's
// layout draws holds the faces' outlines (#2554), and with no Shell (a reader the Company does not know) Settings draw them.
export default async function SettingsLayer({slug,query}:{slug:string,query:SettingsQuery}) {
 // An Agent's settings live on its own page (#4130): an old address opens its Settings, Memory or Advanced settings there.
 const legacy=legacyAgentHref(slug,query);
 if(legacy) redirect(legacy);
 const timing=startSettingsOpen();
 // The reader and their Company are the layout's own read (lib/company-reader, once per request), and the Agents'
 // looks start beside its second half: no read here waits for one it does not need (#1565).
 const of=await companyOf(slug);
 // Signed out (a session that ran out while a page stayed open, a link): sign in, then back to these Settings with their
 // own state (section, agent, period) kept.
 if(!of) { const kept=new URLSearchParams(Object.entries({section:query.section,agent:query.agent,period:query.period,routine:query.routine,app:query.app,tab:query.tab}).filter((entry):entry is [string,string]=>typeof entry[1]==='string')).toString();
  redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/settings${kept?`?${kept}`:''}`)}`); }
 const {user,company}=of;
 if(of.removed) redirect(removedHref(of.removed));
 if(!company) notFound();
 const [reader,looks]=await Promise.all([companyReader(slug),companyLooks(await supabase(),company.id)]);
 const role=reader?.role||'', person=reader?.person;
 markSettingsOpen('frame');
 // Each step's time, written once the response has gone (docs/production-logs.md: settings_opened).
 const render=settingsRenderKind(await headers(),slug,query);
 after(()=>logSettingsOpen(timing,company.id,render));
 return <LooksProvider looks={looks} outlines={!reader} change={roleAtLeast(role,'owner')?{company:company.id,slug,save:changeAgentLook,reset:resetAgentLook}:null}><SettingsPage slug={slug} company={company} userId={user.id} role={role} installOwner={reader?.installOwner??false} personName={person?.name || user.email || ''} workMode={company.work_mode} query={query}/></LooksProvider>;
}
