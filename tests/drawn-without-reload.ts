import { expect, type Page, type Request } from '@playwright/test';

// #3063, #3035: a change made in Settings draws the page again from the server without loading the whole page, which
// would lose an open form and cut off a click made meanwhile (app/settings-redraw.ts). `act` makes the change and waits
// for what it shows; then every read the page asked for since is drawn, no page was loaded in between, and the address is
// the one the person can share again, without the one-off mark a fresh read at Settings' own address carries. A redraw
// keeps the Settings dialog the page drew, too (#3160): a save never mounts the dialog anew to hold its parts' state.
export async function drawnWithoutReload(page:Page,act:()=>Promise<void>) {
 const hadDialog=await page.locator('.sov').count()>0;
 const dialog=hadDialog?await page.evaluateHandle(()=>document.querySelector('.sov')):null;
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
 // Settings still open are the same drawing: a redraw that mounts the dialog anew drops every part's state (#3160).
 if(hadDialog&&await page.locator('.sov').count()>0) expect(await dialog!.evaluate(node=>(node as Element).isConnected),'the Settings dialog is the one drawn before, not a new one').toBe(true);
 await dialog?.dispose();
 await expect.poll(()=>new URL(page.url()).searchParams.has('redrawn'),'the address is clean again, with no redrawMark (app/settings-redraw.ts)').toBe(false);
}
