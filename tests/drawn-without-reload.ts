import { expect, type Page, type Request } from '@playwright/test';

// #3063, #3035: a change made in Settings draws the page again from the server without loading the whole page, which
// would lose an open form and cut off a click made meanwhile (app/settings-redraw.ts). `act` makes the change and waits
// for what it shows; then every read the page asked for since is drawn, no page was loaded in between, and the address is
// the one the person can share again, without the one-off mark a fresh read at Settings' own address carries. A case that
// asks for a dialog kept (`kept: 'dialog'`) also proves the Settings dialog the page drew is the one open after the redraw
// (#3160); only where the case says so, since a move or a close may draw the overlay anew on purpose. A closed overlay
// stays in the page hidden (app/settings-overlay-frame.tsx), so it is no dialog either.
export async function drawnWithoutReload(page:Page,act:()=>Promise<void>,kept:{dialog?:true}={}) {
 const place=()=>page.evaluate(()=>{ const sov=document.querySelector('.sov'); return { open:!!sov&&!sov.classList.contains('is-closing')&&!sov.closest('[hidden]'), at:`${location.pathname}${location.search.replace(/[?&]redrawn=[^&]*/,'')}` }; });
 const before=kept.dialog?await place():null;
 const dialog=before?.open?await page.evaluateHandle(()=>document.querySelector('.sov')):null;
 const redraws:Promise<unknown>[]=[]; const reloads:string[]=[];
 const watch=(request:Request)=>{
  if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) reloads.push(request.url());
  else if(/[?&]_rsc=/.test(request.url())&&!request.headers()['next-router-prefetch']) redraws.push(request.response().then(answer=>{ if(!answer?.ok()) throw new Error(`a redraw had no answer: ${request.url()}`); return answer.finished(); }));
 };
 page.on('request',watch);
 try {
  await act();
  await expect.poll(()=>redraws.length,'the page reads itself again').toBeGreaterThan(0);
  // A read that starts after the last one answered (the fresh read once the address shows the move) is waited for too.
  await expect.poll(async()=>{
   const asked=redraws.length; await Promise.all(redraws);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(done)))));
   return redraws.length===asked;
  },'every read the page asked for is drawn').toBe(true);
 } finally { page.off('request',watch); }
 expect(reloads,'the page is never loaded again').toEqual([]);
 // Settings still open at the same address are the same drawing: a redraw that mounts the dialog anew drops every part's
 // state (#3160).
 if(before) {
  const after=await place();
  if(dialog&&after.open&&after.at===before.at) expect(await dialog.evaluate(node=>(node as Element).isConnected),'the Settings dialog is the one drawn before, not a new one').toBe(true);
  await dialog?.dispose();
 }
 await expect.poll(()=>new URL(page.url()).searchParams.has('redrawn'),'the address is clean again, with no redrawMark (app/settings-redraw.ts)').toBe(false);
}
