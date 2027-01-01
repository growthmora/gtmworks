import { test, expect, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { signIn } from './sign-in';

// #2889, ADR 0058: an automatic update waits for a quiet hour, an hour with no person's action in the app. The app
// records the time of the last one on the update row the updater reads (public.install_updates.used_at): a page opened,
// a page followed inside the app, a request that writes. An open tab that only reads on a timer is not use.
const used=async()=>(await laneRowsAsync<{used:boolean}>('select used_at is not null as used from public.install_updates'))[0]?.used;
const forget=()=>laneRunAsync('update public.install_updates set used_at=null');

test('a page opened, a link followed and a request that writes mark the install used; a tab that only polls does not',async({page})=>{
 // The list of open tabs, which a page sends by itself once it stands, waits here until the mark is cleared.
 let clear=()=>{}; const cleared=new Promise<void>(resolve=>{ clear=resolve; });
 await page.route('**/api/open-tabs',async route=>{ await cleared; await route.continue(); });
 const tabsKept=page.waitForResponse('**/api/open-tabs');
 await signIn(page,'omar@example.com','/c/pq-learning/settings');
 await expect(page.locator('#sov-nav')).toBeVisible();
 await expect.poll(used,{message:'signing in and opening a page is use'}).toBe(true);

 // The tab stays open, sends its own list and reads on a timer, as the Update ready check and the sidebar do. The proxy
 // marks a use as it answers and waits for none (#4582), so the reads go round ten times: a mark of an earlier round is there by a later one.
 await forget(); clear();
 expect((await tabsKept).status()).toBe(200);
 for(let round=0;round<10;round++) {
  await page.evaluate(()=>Promise.all(['/api/install-update','/api/projects?company=10000000-0000-0000-0000-000000000001','/api/install-update'].map(path=>fetch(path,{cache:'no-store'}).then(response=>response.status))));
  expect(await used(),'an open tab that only polls is not use').toBe(false);
 }

 // A link followed inside the app.
 await page.locator('#sov-nav').getByRole('link',{name:'Backup'}).click();
 await expect.poll(used,{message:'following a link is use'}).toBe(true);

 // The page opened again.
 await forget();
 await page.reload();
 await expect.poll(used,{message:'opening a page is use'}).toBe(true);

 // A request that writes, whatever it asks.
 await forget();
 await page.evaluate(()=>fetch('/api/install-quiet-probe',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(response=>response.status));
 await expect.poll(used,{message:'a request that writes is use'}).toBe(true);

 // Signed out, nothing is recorded.
 await forget();
 await page.context().clearCookies();
 await page.goto('/sign-in');
 expect(await used(),'a signed-out visit is not a person using the install').toBe(false);
});
