import { notFound, redirect } from 'next/navigation';
import { i18n } from '@/lib/i18n.mjs';
import { companyReader, removedHref } from '@/lib/company-reader';
import { companyByAddress, planBoardGuestReads, planBoardOn, planBoardPrefix, planBoardPublic, planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { supabase } from '@/lib/supabase';
import { goneAddressTo } from '@/addons/plan-board/contract.mjs';
import Page from '@/app/page-frame';
import { PlanBoardFrame } from './plan-frame';
import { WorkTabs } from '@/app/work-tabs';
import type { Metadata } from 'next';

// Every page of the Plan board offers it to a phone as a web app of its own (#1397): its manifest, in place of
// gtmworks's; installed, it opens on the Company's boards, full screen as an iPhone's too.
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata> {
 const {slug}=await params;
 const {t}=i18n();
 return {manifest:`/api/plan-board/manifest?company=${encodeURIComponent(slug)}`,appleWebApp:{capable:true,title:t('planBoard'),statusBarStyle:'default'}};
}

// The Plan board (#1366, spec #1365, ADR 0045): gtmworks's own frame, the Shell and the page's top bar, with the Plan
// board Add-on's page inside it. The address is the Add-on's own page under /c/<slug>/plan (its root at /c/<slug>/plan,
// its board at /c/<slug>/plan/b/<board>), so back, forward, reload and a shared link land on the same page; the page
// inside is served through the gate at /c/<slug>/plan/addon/<the same page> (lib/plan-board-gate.mjs). Signed out, the
// person signs in and comes back here; a Company they are not a Member of, an install that runs no Add-on, or a Company it
// is not on for (#1367), is the missing page. A board's address is also a public board's (#1370), and so is a Plan card's
// on it, /c/<slug>/plan/c/<card> (#1644): opened by someone who is no Member of the Company, signed in or not, while the
// board is public, it is the Add-on's page alone, read only, with no frame of gtmworks's around it; any other board's or
// card's address goes to sign-in or the missing page as before.
// A Guest of the Company (#1371) has no Role there, so no Shell: no Conversations, no Agents, no settings. Every address of
// the Plan board is the Add-on's page alone for them, which shows them the boards they are on and their cards, and nothing else.
/** The pages of the Plan board's root a Guest opens through the frame, one path segment each (#1390, #1389, #1395, #1867). */
const guestPages=new Set(['search','views','cards','activity']);
export default async function PlanBoardPage({params,searchParams}:{params:Promise<{slug:string,path?:string[]}>,searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const {slug,path=[]}=await params;
 const query=new URLSearchParams(Object.entries(await searchParams).flatMap(([name,value])=>(Array.isArray(value)?value:value===undefined?[]:[value]).map(one=>[name,one]))).toString();
 const page=`${path.map(segment=>`/${encodeURIComponent(segment)}`).join('')}${query?`?${query}`:''}`;
 const reader=await companyReader(slug);
 /** The frame with nothing of the Company around it: a Guest's, or a public board's read signed out. A Guest is a person
  * with notifications, so the app's bell is drawn over their pages; a public visitor has none. Signed out, a comment's
  * address on a public board offers sign-in over its card (#5010). */
 const alone=async(guest?:string)=>{
  const {t}=i18n();
  return <div className="h-dvh"><PlanBoardFrame title={t('planBoard')} frame={`/c/${slug}/plan`} addon={planBoardPrefix(slug)} page={page} alone signedOut={!reader} soloBell={guest?{slug,plan:'plan',person:guest}:undefined}/></div>;
 };
 if(reader&&!reader.company&&planBoardRuns()) {
  const db=await supabase();
  const guestOf=await companyByAddress(db,slug);
  if(guestOf?.guest&&await planBoardOn(db,guestOf.id)) {
   // Their boards' list, their search (#1390), which finds only what is on their boards, their Company views (#1389),
   // which show only their boards, their own pages (#1395, #1867): Your cards and Your activity, each of only
   // the boards they are on, as the Add-on judges, and a board they are on or a Plan card of one; any other address is
   // the missing page, as inside.
   // A page that left the Plan board (#3420) leads a Guest, who has no Settings, to the board's Home.
   const goneHome=path.length===1?goneAddressTo(slug,path[0],{guest:true}):null;
   if(goneHome) redirect(goneHome);
   const theirs=path.length===0||(path.length===1&&guestPages.has(path[0]))||(path.length===2&&(path[0]==='b'||path[0]==='c')&&await planBoardGuestReads(db,slug,reader.user.id,`${path[0]}/${path[1]}`));
   if(!theirs) notFound();
   return alone(reader.user.id);
  }
 }
 // A page that left the Plan board (#3420), the Drawer, the Planner or a Personal Settings page, leads to the board's Home
 // or to gtmworks's Settings, so an old link never shows an error (addons/plan-board/contract.mjs goneAddresses).
 const goneTo=path.length===1?goneAddressTo(slug,path[0]):null;
 if(goneTo&&reader?.company) redirect(goneTo);
 if(!reader?.company&&path.length===2&&(path[0]==='b'||path[0]==='c')&&await planBoardPublic(await supabase(),slug,`${path[0]}/${path[1]}`)) return alone();
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/plan${page}`)}`);
 // A removed Member opening the Plan board's root is told so; a board or card address that is not public stays the
 // missing page for a non-member, as it is for any visitor (#1370).
 if(reader.removed&&path.length===0) redirect(removedHref(reader.removed));
 if(!reader.company||!planBoardRuns()||!await planBoardOn(await supabase(),reader.company.id)) notFound();
 const {t}=i18n();
 // The Plan board is the Work page's first tab (#3701), beside the Kanban board.
 return <Page title={t('planBoard')} holds={{board:true,card:page.startsWith('/c/')}} tabs={<WorkTabs slug={slug} plan/>}>
  <PlanBoardFrame title={t('planBoard')} frame={`/c/${slug}/plan`} addon={planBoardPrefix(slug)} page={page} choices={{reduceMotion:reader.person?.reduceMotion===true,suggestions:reader.person?.showSuggestions!==false}}/>
 </Page>;
}
