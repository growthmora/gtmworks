import { expect, type Page, type Request } from '@playwright/test';
import { movedScreen } from '../lib/device-screens.mjs';
import { readAheadHeader } from '../lib/read-ahead.mjs';
import { doorOf } from './doors';

// #3063, #3035: a change made in Settings draws the page again from the server without loading the whole page, which
// would lose an open form and cut off a click made meanwhile (app/settings-redraw.ts). `act` makes the change and waits
// for what it shows; then every read the page asked for since is drawn, no page was loaded in between, and the address is
// the one the person can share. A case that asks for the Settings page kept (`kept: {settings: true}`) also proves the
// Settings page drawn before is the one open after the redraw (#3160); only where the case says so, since a move or a
// link out draws another page on purpose. Settings are a page of the frame (#3812).
export async function drawnWithoutReload(page:Page,act:()=>Promise<void>,kept:{settings?:true}={}) {
 const place=()=>page.evaluate(()=>({ open:!!document.querySelector('.sov'), at:`${location.pathname}${location.search}` }));
 const before=kept.settings?await place():null;
 const settings=before?.open?await page.evaluateHandle(()=>document.querySelector('.sov')):null;
 const redraws:Promise<unknown>[]=[]; const reloads:string[]=[];
 // What the Device app read ahead as the person pointed at a link: the page's own read once the press opened it (#5792).
 const ahead:Promise<unknown>[]=[]; const from=new URL(page.url()).pathname;
 const asked=()=>new URL(page.url()).pathname===from?redraws:[...redraws,...ahead];
 const device=await doorOf(page.context())==='device';
 const drawn=(request:Request)=>request.response().then(answer=>{ if(!answer?.ok()) throw new Error(`a redraw had no answer: ${request.url()}`); return answer.finished(); });
 const watch=(request:Request)=>{
  if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) {
   // From the Device app, a page that has not moved is a load of the server's: the redraw itself, and no page loaded again.
   if(device&&!movedScreen(new URL(request.url()).pathname)) redraws.push(drawn(request)); else reloads.push(request.url());
  }
  // The server's page is asked for again by Next, the Device app's by its read (device/reads.ts).
  else if(/[?&]_rsc=/.test(request.url())&&!request.headers()['next-router-prefetch']||request.url().includes('/api/screens/')&&!request.headers()[readAheadHeader]) redraws.push(drawn(request));
  else if(request.url().includes('/api/screens/')) { const read=drawn(request); read.catch(()=>{}); ahead.push(read); }
 };
 page.on('request',watch);
 try {
  await act();
  await expect.poll(()=>asked().length,'the page reads itself again').toBeGreaterThan(0);
  // A read that starts after the last one answered (the fresh read once the address shows the move) is waited for too.
  await expect.poll(async()=>{
   const had=asked().length; await Promise.all(asked());
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(done)))));
   return asked().length===had;
  },'every read the page asked for is drawn').toBe(true);
 } finally { page.off('request',watch); }
 expect(reloads,'the page is never loaded again').toEqual([]);
 // Settings still open at the same address are the same drawing: a redraw that mounts the page anew drops every part's
 // state (#3160).
 if(before) {
  const after=await place();
  if(settings&&after.open&&after.at===before.at) expect(await settings.evaluate(node=>(node as Element).isConnected),'the Settings page is the one drawn before, not a new one').toBe(true);
  await settings?.dispose();
 }
}
