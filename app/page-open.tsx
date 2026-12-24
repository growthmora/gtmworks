'use client';
import { useEffect } from 'react';

// An open page's one socket to the web process of the build that drew it (#4495, lib/page-open.mjs): while it is open that
// build keeps running, so a page from before a new version goes on working and never has to load again. The browser says
// nothing on it. One that drops is opened again after a pause, longer each time.
const againAfter=[1000,3000,10000,30000];
export default function PageOpen() {
 useEffect(()=>{
  // The build that drew this page (lib/build-identity.mjs), as Next tells the page's own code: it takes the attribute it wrote
  // off the document as it starts. A development server has none.
  const build=process.env.NEXT_DEPLOYMENT_ID;
  if(!build) return;
  let socket:WebSocket|null=null, timer:ReturnType<typeof setTimeout>|undefined, tries=0, over=false;
  const open=()=>{
   socket=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/api/page-open?dpl=${encodeURIComponent(build)}`);
   socket.addEventListener('open',()=>{ tries=0; });
   socket.addEventListener('close',()=>{ if(!over) timer=setTimeout(open,againAfter[Math.min(tries++,againAfter.length-1)]); });
  };
  open();
  return ()=>{ over=true; clearTimeout(timer); socket?.close(); };
 },[]);
 return null;
}
