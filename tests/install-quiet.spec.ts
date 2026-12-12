import { test, expect } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { signIn } from './sign-in';

// #2889, ADR 0020: an automatic update waits for a quiet hour, an hour with no person's action in the app. The app
// records the time of the last one on the update row the updater reads (public.install_updates.used_at): a page opened,
// a page followed inside the app, a request that writes. An open tab that only reads on a timer is not use.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const used=()=>JSON.parse(query('select used_at is not null as used from public.install_updates'))[0]?.used;
const forget=()=>query('update public.install_updates set used_at=null');

test('a page opened, a link followed and a request that writes mark the install used; a tab that only polls does not',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings');
 await expect(page.locator('#sov-nav')).toBeVisible();
 await expect.poll(used,{message:'signing in and opening a page is use'}).toBe(true);

 // The tab stays open and reads on a timer, as the Update ready check and the sidebar do. The middleware marks a use
 // before it answers, so once every read is answered, a mark would already be there.
 forget();
 await page.evaluate(()=>Promise.all(['/api/install-update','/api/projects?company=10000000-0000-0000-0000-000000000001','/api/install-update'].map(path=>fetch(path,{cache:'no-store'}).then(response=>response.status))));
 expect(used(),'an open tab that only polls is not use').toBe(false);

 // A link followed inside the app.
 await page.locator('#sov-nav').getByRole('link',{name:'Backup'}).click();
 await expect.poll(used,{message:'following a link is use'}).toBe(true);

 // The page opened again.
 forget();
 await page.reload();
 await expect.poll(used,{message:'opening a page is use'}).toBe(true);

 // A request that writes, whatever it asks.
 forget();
 await page.evaluate(()=>fetch('/api/install-quiet-probe',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(response=>response.status));
 await expect.poll(used,{message:'a request that writes is use'}).toBe(true);

 // Signed out, nothing is recorded.
 forget();
 await page.context().clearCookies();
 await page.goto('/sign-in');
 expect(used(),'a signed-out visit is not a person using the install').toBe(false);
});
