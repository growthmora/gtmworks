import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { pageRequests } from './page-quiet';
import { i18n } from '../lib/i18n.mjs';

// #3035: a Settings part loaded on its own (app/settings-lazy.tsx) hydrates what the server drew with every context the
// server drew it with, though a context changed before its code arrived. Here a part's code is held back while a context
// changes; then the code arrives. A context a part reads that changed meanwhile made React hydrate the server's copy with the
// new value and report the page as a mismatch (React #418), which this file's page-error check (tests/offline-browser.ts)
// fails on. The language chosen in Your account is tests/settings-held-language.spec.ts; the page drawn again from the
// server, as the sidebar does once the Agents a Member sees change (app/sidebar-live.tsx), brings the others. The kept
// reads (app/settings-part-read.tsx `DrawnParts`) reach no part held today, so their hold is proved in
// tests/components/settings-lazy.test.tsx. Settings → Models is one lazy unit with no boundary of its own (#2564).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const made:string[]=[];

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });
test.afterEach(async()=>{
 await laneRunAsync(`do $$ begin update public.people set language='en' where id='${omar}'; delete from public.agent_looks where agent_id in (${made.map(id=>`'${id}'`).join(',')||'null'}); delete from public.hermes_agents where id in (${made.map(id=>`'${id}'`).join(',')||'null'}); end $$;`);
 made.length=0;
});

// The chunk whose code holds `marker` waits until `release`.
async function holdCode(page:Page,marker:string) {
 let release=()=>{};
 const held=new Promise<void>(resolve=>{ release=resolve; });
 const state={heldBack:false,release:()=>release()};
 await page.route('**/_next/static/chunks/**',async route=>{
  const response=await route.fetch(); const body=await response.text();
  if(body.includes(marker)) { state.heldBack=true; await held; }
  await route.fulfill({response,body});
 });
 return state;
}
// An Agent the Owner sees joins the Company: the sidebar's next poll finds the Agents changed and draws the page again from
// the server (router.refresh, at Settings' address with no move inside them). Resolved once that drawing is in.
async function drawnAgain(page:Page) {
 const redraws:Promise<unknown>[]=[];
 const watch=(request:import('@playwright/test').Request)=>{ if(/[?&]_rsc=/.test(request.url())&&!request.headers()['next-router-prefetch']) redraws.push(request.response().then(answer=>answer?.finished())); };
 page.on('request',watch);
 const agent=randomUUID(); made.push(agent);
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Redrawn ${agent.slice(0,4)}',false,'ag-${agent.replaceAll('-','')}')`);
 try {
  await expect.poll(()=>redraws.length,{message:'the sidebar draws the page again',timeout:20000}).toBeGreaterThan(0);
  await Promise.all(redraws);
 } finally { page.off('request',watch); }
 return agent;
}
async function opened(page:Page,section:string,marker:string) {
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const code=await holdCode(page,marker);
 // Not to the page's load: the held chunk can be fetched before load fires, so load waits for the chunk this test releases
 // only after the goto, and the goto waited out the test (#3643). The chunk held back is the page this test waits for.
 await page.goto(`/c/rs-learning/settings?section=${section}`,{waitUntil:'commit'});
 await expect.poll(()=>code.heldBack,{message:`the chunk holding ${marker} is held back`,timeout:20000}).toBe(true);
 return code;
}

test('Settings → Models hydrates in the language the server drew it in, though the language was changed while its code was on the way',async({page})=>{
 // The page's own clock, which the test moves on while the part's code is held (#2753); it runs as a clock does otherwise.
 await page.clock.install();
 const code=await opened(page,'models','pv-read-again');
 const heading=page.locator('#md-effort-head .panel-row__t');
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(heading).toHaveText(i18n('en').t('settingsThinkingRow'));
 await laneRunAsync(`update public.people set language='ar' where id='${omar}'`);
 // With no boundary of its own the page waits for the part's code before any of it hydrates: past the sidebar's poll (every
 // 5 seconds), which would bring the new language, nothing has asked the server for the page or the sidebar, so nothing
 // reaches the part before its code does.
 const asked:string[]=[];
 const askedOf=(url:URL)=>url.searchParams.has('_rsc')||url.pathname.startsWith('/api/');
 page.on('request',request=>{ const url=new URL(request.url()); if(askedOf(url)) asked.push(url.pathname+url.search); });
 const requests=await pageRequests(page,askedOf);
 await page.clock.runFor(8000);
 await requests.quiet('the page while the part\'s code is held');
 expect(asked).toEqual([]);
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 code.release();
 // Hydrated in English, with no mismatch reported; the page drawn again then brings the Arabic, which the part follows.
 await expect(heading).toHaveText(i18n('en').t('settingsThinkingRow'));
 await drawnAgain(page);
 await expect(page.locator('html')).toHaveAttribute('lang','ar');
 await expect(heading).toHaveText(i18n('ar').t('settingsThinkingRow'));
});

test('a Settings part hydrates with the Agents\' looks it was drawn with when the page is drawn again with a changed look before its code arrives',async({page})=>{
 const lead=randomUUID(); made.push(lead);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Looked',false,'ag-${lead.replaceAll('-','')}');
  insert into public.agent_looks(agent_id,company_id,auto_shape,auto_colour,auto_temperament) values ('${lead}','${company}','circle','indigo','calm') on conflict (agent_id) do nothing;
 end $$;`);
 const code=await opened(page,'tools','tk-unknown');
 await laneRunAsync(`update public.agent_looks set picked_colour='rose' where agent_id='${lead}'`);
 await drawnAgain(page);
 code.release();
 await expect(page.locator('#tk-list, #tk-none, #tk-unread').first()).toBeVisible();
});
