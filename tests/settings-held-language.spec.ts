import { test, expect } from './fresh-seed';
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
// of the language a part was drawn in is proved in tests/components/settings-lazy.test.tsx.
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
 await page.goto('/c/rs-learning/settings?section=account');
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
