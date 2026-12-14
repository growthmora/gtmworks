import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { headers } from 'next/headers';
import { settingsRenderKind } from '@/lib/diagnostics.mjs';
import { logSettingsOpen, markSettingsOpen, startSettingsOpen } from '@/lib/settings-open-timing';
import { supabase } from '@/lib/supabase';
import { companyOf, companyReader } from '@/lib/company-reader';
import SettingsOverlay from './settings-overlay';
import { OnSettingsAddress } from './settings-address';
import { companyLooks } from '@/lib/agent-looks';
import { LooksProvider } from '@/lib/agent-looks-client';
import { changeAgentLook, resetAgentLook } from './agent-look-actions';
import { roleAtLeast } from '@/lib/member-roles.mjs';

export type SettingsQuery = Parameters<typeof SettingsOverlay>[0]['query'];

// Settings as a layer of the Company's pages (#612; app/c/[slug]/@settings): the overlay over whatever page the person
// was on, read with their own session. A Company they cannot read draws nothing here: the page says it was not found.
// It is drawn beside the page, outside its Shell, so it reads the Company's looks for its own faces once (#697). The Shell
// the Company's layout draws holds the faces' outlines (#2554); with no Shell (a reader the Company does not know), Settings draws them.
export default async function SettingsLayer({slug,query}:{slug:string,query:SettingsQuery}) {
 const timing=startSettingsOpen();
 // The reader and their Company are the layout's own read (lib/company-reader, once per request), and the Agents'
 // looks start beside its second half: no read here waits for one it does not need (#1565).
 const of=await companyOf(slug);
 // Signed out (a session that ran out while a page stayed open, a link): sign in, then back to these Settings with their
 // own state (section, agent, period) kept.
 if(!of) { const kept=new URLSearchParams(Object.entries({section:query.section,agent:query.agent,period:query.period,routine:query.routine,app:query.app,tab:query.tab}).filter((entry):entry is [string,string]=>typeof entry[1]==='string')).toString();
  redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/settings${kept?`?${kept}`:''}`)}`); }
 const {user,company}=of;
 if(!company) return null;
 const [reader,looks]=await Promise.all([companyReader(slug),companyLooks(await supabase(),company.id)]);
 const role=reader?.role||'', person=reader?.person;
 markSettingsOpen('frame');
 // Each step's time, written once the response has gone (docs/production-logs.md: settings_opened).
 const render=settingsRenderKind(await headers(),slug,query);
 after(()=>logSettingsOpen(timing,company.id,render));
 return <OnSettingsAddress slug={slug}><LooksProvider looks={looks} outlines={!reader} change={roleAtLeast(role,'owner')?{company:company.id,slug,save:changeAgentLook,reset:resetAgentLook}:null}><SettingsOverlay slug={slug} company={company} userId={user.id} role={role} installOwner={reader?.installOwner??false} personName={person?.name || user.email || ''} workMode={company.work_mode} query={query}/></LooksProvider></OnSettingsAddress>;
}
