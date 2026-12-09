import { test, expect } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { updateHostOf } from './lane.mjs';
import { signIn } from './sign-in';
import { readFileSync, readdirSync } from 'node:fs';

// #442: a lane's app is gtmworks 0.0.1 and reads the newest release from its lane's address (scripts/web.sh). This
// spec starts a fake release source there with a newer release that brings one entry: the install owner sees Update
// ready with it, the command and Update now, and Backup in Settings, hides it, and it stays hidden — also as a
// Contributor of another Company (#917); a Manager and an Administrator of another Company who is not the install owner
// see none of it (#917).
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const arrived={issue:999999,date:'2026-11-21',en:{title:'Faster boards',body:'The board opens at once, however many cards it holds.'},ar:{title:'بوردات أسرع',body:'البورد بيفتح على طول، مهما كان فيه كروت.'}};
const fakeSource=()=>new Promise<Server>(resolve=>{
 const server=createServer((request,response)=>{
  const body=request.url==='/releases?per_page=100&page=1'?[{tag_name:'v9.9.9',published_at:new Date(Date.now()-2*86400000).toISOString()}]
   // The release's closed list and its entries' own files (#1231): this build's, and one more it brings.
   :request.url==='/v9.9.9/lib/whats-new.json'?JSON.parse(readFileSync('lib/whats-new.json','utf8'))
   :request.url==='/git/trees/v9.9.9:lib/whats-new'?{tree:[...readdirSync('lib/whats-new'),`${arrived.issue}.json`].map(path=>({path,type:'blob'}))}
   :request.url===`/v9.9.9/lib/whats-new/${arrived.issue}.json`?arrived:null;
  response.writeHead(body?200:404,{'content-type':'application/json'}).end(JSON.stringify(body));
 });
 server.listen(8643,updateHostOf(),()=>resolve(server));
});

test('the install owner on an older version sees Update ready with what it brings, the command and Update now, and Backup in Settings; a Manager and an Administrator of another Company see none of it',async({page})=>{
 query(`update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002')`);
 // multi is an Owner of Aleem alone, never the install owner.
 query(`update public.members set role='owner' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000005'`);
 query(`update public.companies set work_mode='team' where id='10000000-0000-0000-0000-000000000003'`);
 const source=await fakeSource();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const item=page.getByRole('button',{name:'Update ready',exact:true});
  await item.click();
  const dialog=page.getByRole('dialog',{name:'Update ready'});
  await expect(dialog).toContainText('gtmworks v9.9.9 came out 2 days ago.');
  await expect(dialog).toContainText('Faster boards The board opens at once, however many cards it holds.');
  await expect(dialog.locator('code')).toHaveText('gtmworks update');
  await expect(dialog.getByRole('button',{name:'Copy the command gtmworks update'})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Update now'})).toBeVisible();
  await dialog.getByRole('button',{name:'Hide until the next version'}).click();
  await expect(item).toHaveCount(0);
  // Opened again, the check answers the same version, and it stays hidden.
  const checked=page.waitForResponse(response=>response.url().includes('/api/update'));
  await page.reload();
  expect((await (await checked).json()).update.version).toBe('v9.9.9');
  await expect(page.locator('#btn-apps')).toBeVisible();
  await expect(item).toHaveCount(0);
  // Settings › Backup is the install owner's alone (#917).
  await page.goto('/c/rs-learning/settings');
  await expect(page.locator('#sov-nav').getByRole('link',{name:'Backup'})).toBeVisible();

  // The flag alone, whatever their Role in the Company (#917): as a Contributor of Aleem the install owner still sees
  // Update ready and Settings › Backup, and the server still answers them.
  query(`update public.members set role='contributor' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000001'`);
  await page.context().clearCookies();
  await page.evaluate(()=>localStorage.clear());
  await signIn(page,'omar@example.com','/c/aleem/settings');
  await expect(page.getByRole('button',{name:'Update ready',exact:true})).toBeVisible();
  await expect(page.locator('#sov-nav').getByRole('link',{name:'Backup'})).toBeVisible();
  expect((await page.request.get('/api/update')).status()).toBe(200);

  await page.context().clearCookies();
  await signIn(page,'manager@example.com','/c/rs-learning/home');
  await expect(page.locator('#btn-apps')).toBeVisible();
  await expect(page.getByRole('button',{name:'Update ready',exact:true})).toHaveCount(0);

  // An Administrator of another Company who is not the install owner sees neither, and the server refuses both (#917).
  await page.context().clearCookies();
  await signIn(page,'multi@example.com','/c/aleem/settings');
  await expect(page.locator('#sov-nav')).toBeVisible();
  await expect(page.locator('#sov-nav').getByRole('link',{name:'Backup'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Update ready',exact:true})).toHaveCount(0);
  expect((await page.request.get('/api/install-update')).status()).toBe(401);
  expect((await page.request.get('/api/update')).status()).toBe(403);
 } finally { await new Promise(resolve=>source.close(resolve)); }
});
