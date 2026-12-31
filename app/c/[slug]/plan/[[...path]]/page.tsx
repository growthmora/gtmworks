import { i18n } from '@/lib/i18n.mjs';
import { planBoardPrefix } from '@/lib/plan-board-gate.mjs';
import { drawnFrom } from '@/lib/screen-read';
import Page from '@/app/page-frame';
import { PlanBoardFrame } from './plan-frame';
import { planScreen } from './screen-read';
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
// What it is drawn from is its screen's read (screen-read.ts, #5789), which GET /api/screens/plan answers too.
export default async function PlanBoardPage({params,searchParams}:{params:Promise<{slug:string,path?:string[]}>,searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const {slug,path=[]}=await params;
 const query=new URLSearchParams(Object.entries(await searchParams).flatMap(([name,value])=>(Array.isArray(value)?value:value===undefined?[]:[value]).map(one=>[name,one]))).toString();
 const {person,data:{page,reader,choices}}=drawnFrom(await planScreen({slug,path,query}));
 const {t}=i18n();
 const frame={title:t('planBoard'),frame:`/c/${slug}/plan`,addon:planBoardPrefix(slug),page};
 // The frame with nothing of the Company around it: a Guest's, or a public board's read signed out. A Guest is a person
 // with notifications, so the app's bell is drawn over their pages; a public visitor has none. Signed out, a comment's
 // address on a public board offers sign-in over its card (#5010).
 if(reader!=='member') return <div className="h-dvh"><PlanBoardFrame {...frame} alone signedOut={!person} soloBell={reader==='guest'?{slug,plan:'plan',person}:undefined}/></div>;
 // The Plan board is the Work page's first tab (#3701), beside the Kanban board.
 return <Page title={t('planBoard')} holds={{board:true,card:page.startsWith('/c/')}} tabs={<WorkTabs slug={slug} plan/>}>
  <PlanBoardFrame {...frame} choices={choices??undefined}/>
 </Page>;
}
