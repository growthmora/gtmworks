import { test, expect, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { pageRequests } from './page-quiet';
import { i18n, type Language } from '../lib/i18n.mjs';
import noteEn from '../lib/messages/member-note.en.json';
import noteAr from '../lib/messages/member-note.ar.json';

// #3017: a Settings part loaded on its own (app/settings-lazy.tsx) and a language chosen in Your account before its code
// arrives. Here the member note's code is held back while the language is changed, and the save's answer is in, as on a
// loaded machine. Before #3017, React hydrated the server's words with the new language's and reported a mismatch (React
// #418), which this file's page-error check (tests/offline-browser.ts) fails on. Since #3121 the save draws Settings
// afresh at their own address, so the note is drawn in the browser in the chosen language once its code arrives; the hold
// of the language a part was drawn in is proved by the second case, where the page is drawn again in place.
test('a language chosen before the member note has its code changes the page with no hydration mismatch (#3017)',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/home');
 let release=()=>{};
 const held=new Promise<void>(resolve=>{ release=resolve; });
 let heldBack=false;
 await page.route('**/_next/static/chunks/**',async route=>{
  const response=await route.fetch(); const body=await response.text();
  // The member note's chunk is the one that carries its own words (app/member-note.tsx).
  if(body.includes('memberNotePlaceholder')) { heldBack=true; await held; }
  await route.fulfill({response,body});
 });
 // To the commit, not the load, which can wait on the held chunk (tests/settings-held-redraw.spec.ts `opened`, #3643).
 await page.goto('/c/rs-learning/settings?section=account',{waitUntil:'commit'});
 const drawn=await page.locator('html').getAttribute('lang') as Language;
 const chosen:Language=drawn==='ar'?'en':'ar';
 const note=page.locator('#ac-note');
 // Drawn by the server, waiting for its code.
 await expect(note).toHaveAttribute('readonly','');
 await expect.poll(()=>heldBack,{message:'the member note\'s chunk (the one holding memberNotePlaceholder) is held back'}).toBe(true);
 const requests=await pageRequests(page,url=>!url.pathname.startsWith('/_next/static/'));
 let sent=false;
 page.on('request',request=>{ if(request.method()==='POST'&&request.headers()['next-action']) sent=true; });
 const choice=page.locator(`#ac-lang-${chosen}`);
 // A press before the page has hydrated does nothing, so it is made again until the save goes.
 await expect(async()=>{ await choice.click(); await expect.poll(()=>sent,{timeout:3000}).toBe(true); }).toPass({timeout:30000});
 // The save's answer is in and Settings are drawn again, with the note's code still held back. At Settings' own address
 // they are read afresh under a one-off address (app/settings-redraw.ts, #3121), which draws the section anew: the note
 // waits for its code in the language chosen, not over the server's copy in the old one.
 await requests.quiet('the language save');
 await expect(page.locator('#ac-h-lang')).toContainText(i18n(chosen).t('interfaceLanguage'));
 release();
 await expect(page.locator('html')).toHaveAttribute('lang',chosen);
 await expect(note).not.toHaveAttribute('readonly');
 await expect(page.locator('#ac-h-note')).toContainText((chosen==='ar'?noteAr:noteEn).memberNote);
 await expect(page.locator('#ac-h-lang')).toContainText(i18n(chosen).t('interfaceLanguage'));
});

// The same hold where the page is drawn again in place, as before #3121 for the save itself: the language is changed
// elsewhere (another tab) while the note's code is held, and the sidebar's own poll draws the page again once the Agents
// the Owner sees change (app/sidebar-live.tsx, a router.refresh at Settings' address with no move inside them). The
// server's copy of the note stays, read-only, in the language it was drawn in until its code arrives, then hydrates with
// no mismatch and follows the new one (#3017).
test('a language changed while the member note waits for its code, and brought by the page drawn again in place, keeps the server\'s note until it hydrates (#3017)',async({page})=>{
 const omar='20000000-0000-0000-0000-000000000001', company='10000000-0000-0000-0000-000000000001', agent=randomUUID();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  let release=()=>{}; let heldBack=false;
  const held=new Promise<void>(resolve=>{ release=resolve; });
  await page.route('**/_next/static/chunks/**',async route=>{
   const response=await route.fetch(); const body=await response.text();
   if(body.includes('memberNotePlaceholder')) { heldBack=true; await held; }
   await route.fulfill({response,body});
  });
  await page.goto('/c/rs-learning/settings?section=account',{waitUntil:'commit'});
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  const note=page.locator('#ac-note');
  await expect(note).toHaveAttribute('readonly','');
  await expect.poll(()=>heldBack,{message:'the member note\'s chunk is held back'}).toBe(true);
  await expect(page.locator('#ac-h-note')).toContainText(noteEn.memberNote);
  // The server's note as first drawn: drawn again in place, it is the same node, never one a reload drew anew.
  const first=await note.elementHandle();
  await laneRunAsync(`update public.people set language='ar' where id='${omar}'`);
  const redraws:Promise<unknown>[]=[];
  page.on('request',request=>{ if(/[?&]_rsc=/.test(request.url())&&!request.headers()['next-router-prefetch']) redraws.push(request.response().then(answer=>answer?.finished())); });
  await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Redrawn ${agent.slice(0,4)}',false,'ag-${agent.replaceAll('-','')}')`);
  await expect.poll(()=>redraws.length,{message:'the sidebar draws the page again',timeout:20000}).toBeGreaterThan(0);
  await Promise.all(redraws);
  await expect(page.locator('html')).toHaveAttribute('lang','ar');
  // Drawn again in place, the note waiting for its code is still the server's copy.
  await expect(note).toHaveAttribute('readonly','');
  expect(await first!.evaluate(node=>node.isConnected),'the note drawn first is still on the page').toBe(true);
  await expect(page.locator('#ac-h-note')).toContainText(noteEn.memberNote);
  release();
  await expect(note).not.toHaveAttribute('readonly');
  await expect(page.locator('#ac-h-note')).toContainText(noteAr.memberNote);
 } finally {
  await laneRunAsync(`do $$ begin update public.people set language='en' where id='${omar}'; delete from public.hermes_agents where id='${agent}'; end $$;`);
 }
});
