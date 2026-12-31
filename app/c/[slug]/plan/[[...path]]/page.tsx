import { drawnFrom } from '@/lib/screen-read';
import { planScreen } from './screen-read';
import { planBoardApp, PlanView } from './screen';
import type { Metadata } from 'next';

export const generateMetadata=async({params}:{params:Promise<{slug:string}>}):Promise<Metadata>=>planBoardApp((await params).slug);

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
 return <PlanView slug={slug} {...drawnFrom(await planScreen({slug,path,query}))}/>;
}
