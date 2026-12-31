import { useLayoutEffect, type ComponentProps } from 'react';
import { planBoardApp, PlanView } from '@/app/c/[slug]/plan/[[...path]]/screen';

/** The Plan board's place, and what its page on the server says in the document's head beside it: the web app a phone installs it as
 * (#1397). A page has one manifest, so the app's own is back as the person leaves the board. */
export function PlanBoard(given:ComponentProps<typeof PlanView>) {
 const {manifest,appleWebApp:{capable,title,statusBarStyle}}=planBoardApp(given.slug);
 useLayoutEffect(()=>{
  const link=document.querySelector<HTMLLinkElement>('link[rel="manifest"]'), own=link?.getAttribute('href');
  if(!link||!own) return;
  link.setAttribute('href',manifest); return ()=>link.setAttribute('href',own);
 },[manifest]);
 return <>{capable&&<meta name="mobile-web-app-capable" content="yes"/>}<meta name="apple-mobile-web-app-title" content={title}/><meta name="apple-mobile-web-app-status-bar-style" content={statusBarStyle}/><PlanView {...given}/></>;
}
