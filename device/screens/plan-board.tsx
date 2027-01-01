import { useLayoutEffect } from 'react';
import type { PlanScreen } from '@/app/c/[slug]/plan/[[...path]]/screen-read';
import type { PlanRunScreen } from '@/app/c/[slug]/plan/runs/[mention]/screen-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useBoard=apart(['plan'],()=>import('@/app/c/[slug]/plan/[[...path]]/screen')), useRun=apart(['plan-run'],()=>import('@/app/c/[slug]/plan/runs/[mention]/screen'));
/** The Plan board's place, and what its page on the server says in the document's head beside it: the web app a phone installs it as
 * (#1397). A page has one manifest, so the app's own is back as the person leaves the board. */
function Plan({slug,person,data}:Given) {
 const {planBoardApp,PlanView}=useBoard(), {manifest,appleWebApp:{capable,title,statusBarStyle}}=planBoardApp(slug);
 useLayoutEffect(()=>{
  const link=document.querySelector<HTMLLinkElement>('link[rel="manifest"]'), own=link?.getAttribute('href');
  if(!link||!own) return;
  link.setAttribute('href',manifest); return ()=>link.setAttribute('href',own);
 },[manifest]);
 return <>{capable&&<meta name="mobile-web-app-capable" content="yes"/>}<meta name="apple-mobile-web-app-title" content={title}/><meta name="apple-mobile-web-app-status-bar-style" content={statusBarStyle}/><PlanView slug={slug} person={person} data={data as PlanScreen}/></>;
}
function PlanRun({slug,data}:Given) { const {PlanRunView}=useRun(); return <PlanRunView slug={slug} data={data as PlanRunScreen}/>; }
export const planBoard:Draws<'planBoard'>={plan:Plan,'plan-run':PlanRun};
