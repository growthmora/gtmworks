import type { ReactNode } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import { companyOf, companyReader } from '@/lib/company-reader';
import Shell, { preloadShell } from '@/app/shell';
import { AgentAboutsProvider } from '@/app/agent-abouts';
import { PartsReader } from '@/app/settings-part-read';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { PeopleFacesProvider } from '@/app/person-face';
import { ReduceMotionMark } from '@/app/reduce-motion-mark';

// Every Company page, with Settings as a layer over it (#612). The Shell (the sidebar and the frame) is drawn here once
// (#789): moving between the Company's pages draws only the page, which draws its own top bar and content
// (app/page-frame), and a press paints the page's loading frame inside the Shell at once (app/frame.tsx, #771).
// The `settings` slot holds the overlay: opened from a page of the Company it is drawn over that page, which stays as it
// was (its scroll, its drafts) and is out of reach while the dialog is open (data-workspace, which the Shell draws,
// app/settings-page-frame.tsx); opened at its own address it is drawn over the Company's frame. Closing returns to the
// page underneath. Signed out, or in a Company the person is not a Member of, there is no Shell: the page sends them to
// sign in, or answers "not found".
export default async function CompanyLayout({children,settings,params}:{children:ReactNode,settings:ReactNode,params:Promise<{slug:string}>}) {
 const {slug}=await params;
 // Every read of the reader's goes out with the sign-in check (#3672): companyOf starts the Company's page reads, named by
 // its address (lib/company-page-reads), and the Shell's and the reader's Role take their parts from them once the check
 // names the person. The Shell's reads start as soon as the Company is found among the reader's own.
 const of=await companyOf(slug);
 if(of?.company) preloadShell(of.company.id,of.user.id);
 const reader=await companyReader(slug);
 const company=reader?.company;
 if(!reader||!company) return <><div className="contents" data-workspace>{children}</div>{settings}</>;
 const {t}=i18n();
 const roleNames:Record<string,string>={owner:t('owner'),manager:t('manager'),contributor:t('contributor'),viewer:t('viewer')};
 // Every Agent's About, from the Engine's profile list, read once for the screen after it is drawn (#2104, ADR 0030):
 // the Shell's sidebar and the page inside it share the read with the Settings overlay beside them. The people's photos
 // (#3418) are given to every face under both the same way.
 return <PeopleFacesProvider faces={reader.faces}><AgentAboutsProvider company={company.id}><PartsReader person={reader.user.id}/><ReduceMotionMark on={reader.person?.reduceMotion===true}/><Shell company={company} companies={reader.companies} personId={reader.user.id} personName={reader.person?.name||reader.user.email||''} role={roleNames[reader.role]||''} memberRole={reader.role} owner={roleAtLeast(reader.role,'owner')} installOwner={reader.installOwner} canWrite={reader.canWrite} people={reader.faces}>{children}</Shell>{settings}</AgentAboutsProvider></PeopleFacesProvider>;
}
