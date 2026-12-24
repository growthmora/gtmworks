'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { cardAddress } from '@/lib/card-address';
import { takeNews, type News } from '@/lib/task-news';
import { pushState } from '@/addons/plan-board/public/page/push-client.js';
import { useEveryBoardCards } from './board-read';
import { dismissToast, toast } from './toast';

// Tells a person of the Tasks they made (#4908, lib/task-news.ts): a toast on the page they are on, or, while no page of
// gtmworks is the one before them, a notification on a device they turned notifications on in, shown by the service worker
// that shows the others (addons/plan-board/public/sw.js), which opens the Task. The Shell draws it once for each Company.
const said:Record<News['what'],string>={done:'taskNewsDone',blocked:'taskNewsBlocked',failed:'taskNewsFailed'};
const before=()=>document.visibilityState==='visible'&&document.hasFocus();
// A page the person is on tells it first, so the others wait this long before they do.
const behind=1500;

export default function TaskNews({slug,company,person}:{slug:string,company:string,person:string}) {
 const {t}=useI18n(); const router=useRouter(); const {cards,at}=useEveryBoardCards(company);
 useEffect(()=>{
  if(!cards||at===undefined) return;
  const root=`/c/${slug}/plan/addon/`;
  const how=async()=>{
   if(before()) return 'page';
   if(await pushState(root)==='on') { const worker=await navigator.serviceWorker.getRegistration(`${root}sw.js`); if(worker) return worker; }
   return document.visibilityState==='visible'?'page':null;
  };
  const tell=async()=>{
   const taken=await takeNews<'page'|ServiceWorkerRegistration>(company,person,at,cards,how); if(!taken) return;
   const {news}=taken; const [first,...more]=news; const href=(one:News)=>cardAddress(slug,one.id,one.board);
   if(taken.how!=='page') {
    const worker=taken.how;
    await Promise.all(news.map(one=>worker.showNotification(t(said[one.what],one.title),{tag:`task-${one.id}`,lang:'en',dir:'auto',data:{url:new URL(href(one),location.href).href}})));
    return;
   }
   toast(more.length?t(...counted('taskNewsMore',more.length,t(said[first.what],first.title),more.length)):t(said[first.what],first.title),{icon:first.what==='done'?'check':'alert',
    action:{label:t(more.length?'taskNewsBoard':'taskNewsOpen'),run:()=>{ dismissToast(); router.push(more.length?`/c/${slug}/work/kanban`:href(first)); }}});
  };
  const timer=setTimeout(()=>void tell().catch(()=>{}),before()?0:behind);
  return ()=>clearTimeout(timer);
 },[cards,at,company,person,slug,t,router]);
 return null;
}
