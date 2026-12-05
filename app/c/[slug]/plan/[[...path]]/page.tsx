import { notFound, redirect } from 'next/navigation';
import { getI18n } from '@/lib/i18n-server';
import { companyReader } from '@/lib/company-reader';
import { planBoardOn, planBoardPrefix, planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { supabase } from '@/lib/supabase';
import Page from '@/app/page-frame';
import { PlanBoardFrame } from './plan-frame';

// The Plan board (#1366, spec #1365, ADR 0045): gtmworks's own frame, the Shell and the page's top bar, with the Plan
// board Add-on's page inside it. The address is the Add-on's own page under /c/<slug>/plan (its root at /c/<slug>/plan,
// its board at /c/<slug>/plan/b/<board>), so back, forward, reload and a shared link land on the same page; the page
// inside is served through the gate at /c/<slug>/plan/addon/<the same page> (lib/plan-board-gate.mjs). Signed out, the
// person signs in and comes back here; a Company they are not a Member of, an install that runs no Add-on, or a Company it
// is not on for (#1367), is the missing page.
export default async function PlanBoardPage({params,searchParams}:{params:Promise<{slug:string,path?:string[]}>,searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const {slug,path=[]}=await params;
 const query=new URLSearchParams(Object.entries(await searchParams).flatMap(([name,value])=>(Array.isArray(value)?value:value===undefined?[]:[value]).map(one=>[name,one]))).toString();
 const page=`${path.map(segment=>`/${encodeURIComponent(segment)}`).join('')}${query?`?${query}`:''}`;
 const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/plan${page}`)}`);
 if(!reader.company||!planBoardRuns()||!await planBoardOn(await supabase(),reader.company.id)) notFound();
 const {t}=await getI18n();
 return <Page title={t('planBoard')}>
  <PlanBoardFrame title={t('planBoard')} frame={`/c/${slug}/plan`} addon={planBoardPrefix(slug)} page={page}/>
 </Page>;
}
