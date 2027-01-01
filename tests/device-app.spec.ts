import { test, expect, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { chooseDoor, pictured } from './doors';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { drawnForHeader } from '../lib/drawn-for.mjs';
import { deviceCookie } from '../lib/device-screens.mjs';

// The Device app (#5783, ADR 0115): with its switch on, All conversations and the frame around it run from files the browser
// keeps. That the screen does what it did is its own specs' to say, run through this door too (tests/doors.ts).
const company='10000000-0000-0000-0000-000000000001', owner='20000000-0000-0000-0000-000000000001', lead='a6730000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`, home='/c/pq-learning/conversations';
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.afterEach(async()=>{ await fake?.close(); });

/** The Owner's Conversations with Lead, a few hours apart, as their Engine keeps them. */
async function conversations() {
 const made=randomUUID().slice(0,8), id=(n:number)=>`c5783000-0000-0000-0000-${String(n).padStart(12,'0')}`;
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','f6730000-0000-0000-0000-000000000001','Lead',true,'${profile}')
   on conflict (id) do update set name=excluded.name,is_default=true,profile=excluded.profile;
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  delete from public.conversations where company_id='${company}';
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at)
   select ('c5783000-0000-0000-0000-'||lpad(g::text,12,'0'))::uuid,'${company}','${owner}','${lead}','Lead','session-${made}-'||g,now()-make_interval(hours=>g*30) from generate_series(1,8) g;
 end $$;`);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 for(let n=1;n<=8;n++) fake.settings.sessions.set(`session-${made}-${n}`,{profile,messages:[{role:'user',content:`Plan number ${n}`,timestamp:Math.floor(Date.now()/1000)-n*30*3600}]});
 return {id};
}
/** Every page the window asks the server to draw: a document of its own, or one of Next's requests for a part. */
function pagesAsked(page:Page) {
 const asked:string[]=[];
 page.on('request',request=>{ const {pathname}=new URL(request.url());
  if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) asked.push(pathname);
  else if(request.headers().rsc) asked.push(`part of ${pathname}`); });
 return asked;
}
const rows=(page:Page)=>page.locator('.cv-list .cv-row');
/** Whether the page drawn is the Device app's: its files start it, and Next's do not. */
const drawnBy=(page:Page)=>page.evaluate(()=>[...document.scripts].some(script=>script.src.includes('/_next/static/chunks/'))||performance.getEntriesByType('resource').some(entry=>entry.name.includes('/_next/static/chunks/'))?'server':'device');

// Its own answers to the app's requests need them seen by Playwright, which a service worker can hide (playwright.config.ts, `device`).
test.use({serviceWorkers:'block'});
test('with the switch on, All conversations opens in the frame and works, with no page asked of the server but the one that starts it',async({page,context})=>{
 await conversations();
 await signIn(page,'omar@example.com',home);
 await expect(rows(page)).toHaveCount(8);
 expect(await drawnBy(page)).toBe('server');
 await chooseDoor(context,'device');
 const asked=pagesAsked(page);
 const start=await page.goto(home);
 // The page that starts it is never kept, and carries what every page of gtmworks does.
 const headers=start!.headers();
 expect(headers['cache-control']).toContain('no-store');
 expect(headers['content-security-policy']).toContain("frame-ancestors 'self'");
 expect(headers['x-frame-options']).toBe('SAMEORIGIN');
 await expect(rows(page)).toHaveCount(8);
 expect(await drawnBy(page)).toBe('device');
 // The frame around it: the rail, the panel with this person's chats, and the entry marked as the open one.
 await expect(page.locator('#sb-recent .thread-item')).toHaveCount(5);
 await expect(page.locator('#sb-recent').getByRole('link',{name:'All conversations'})).toHaveAttribute('aria-current','page');
 await expect(page).toHaveTitle(/^All conversations/);
 // A write, through its action: the row leaves Current and stands under Archived, and the address says which is open.
 const row=rows(page).filter({hasText:'Plan number 2'});
 const sent=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/actions/archiveConversations');
 await row.hover(); await row.getByRole('button',{name:/^Archive/}).click();
 // It says whom the screen was drawn for, as every write does.
 expect((await sent).headers()[drawnForHeader]).toBe(owner);
 await expect(rows(page)).toHaveCount(7);
 await page.getByRole('button',{name:/^Archived/}).click();
 await expect(page).toHaveURL(/\?tab=archived$/);
 await expect(rows(page)).toHaveCount(1);
 // The panel's own link leads back to Current, in place.
 await page.locator('#sb-recent').getByRole('link',{name:'All conversations'}).click();
 await expect(page).toHaveURL(new RegExp(`${home}$`));
 expect(asked).toEqual([home]);
 // Its files are named by what they hold and kept for good.
 const files=await page.evaluate(()=>performance.getEntriesByType('resource').map(entry=>entry.name).filter(name=>/\/_next\/static\/device\/.*\.(js|css)$/.test(name)));
 expect(files.length).toBeGreaterThan(1);
 for(const file of files) { expect(file).toMatch(/-[\w-]{8}\.(js|css)$/); expect((await page.request.get(file)).headers()['cache-control']).toContain('immutable'); }
});

test('a press on a page of the server\'s opens it in the same window, and Back returns; the switch in Settings turns the app on and off',async({page,context})=>{
 await conversations();
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=account');
 const device=page.getByRole('switch',{name:'Device app'});
 // Off at first, and nothing is kept on a device that never pressed it.
 await expect(device).toHaveAttribute('aria-checked','false');
 expect((await context.cookies()).filter(({name})=>name===deviceCookie)).toEqual([]);
 await device.click();
 await expect(page).toHaveURL(new RegExp(`${home}$`));
 await expect(rows(page)).toHaveCount(8);
 expect(await drawnBy(page)).toBe('device');
 const asked=pagesAsked(page);
 // Turned off meanwhile in another tab, whose cookie this one reads: every screen of a Company has moved.
 await chooseDoor(context,'server');
 const still='/c/pq-learning/numbers';
 await page.locator('.shell-rail').getByRole('link',{name:'Numbers',exact:true}).click();
 await expect(page).toHaveURL(still);
 await expect.poll(()=>drawnBy(page)).toBe('server');
 expect(asked.filter(path=>!path.startsWith('part of '))).toEqual([still]);
 expect(context.pages()).toHaveLength(1);
 await chooseDoor(context,'device');
 await page.goBack();
 await expect(page).toHaveURL(new RegExp(`${home}$`));
 await expect(rows(page)).toHaveCount(8);
 expect(await drawnBy(page)).toBe('device');
 // Off again: this page stays, and the next one is the server's.
 await page.goto('/c/pq-learning/settings?section=account');
 await expect(device).toHaveAttribute('aria-checked','true');
 await device.click();
 await expect(device).toHaveAttribute('aria-checked','false');
 expect((await context.cookies()).filter(({name})=>name===deviceCookie)).toEqual([]);
 await page.locator('.shell-rail').getByRole('link',{name:'Agents',exact:true}).click();
 await expect(page).toHaveURL('/c/pq-learning/agents');
 expect(await drawnBy(page)).toBe('server');
});

test('a session that ended goes to sign in and returns; a Company of others is "not found"; a read that failed says so, with Try again',async({page,context,clientErrors})=>{
 clientErrors.expect({source:'error-page',message:/screens\/conversations was answered with status 503/});
 await conversations();
 await chooseDoor(context,'device');
 // Signed out, with the tab asked for: sign-in leads back to it.
 await signIn(page,'omar@example.com',`${home}?tab=both`);
 await expect(page).toHaveURL(new RegExp(`${home}\\?tab=both$`));
 await expect(page.getByRole('button',{name:/^Both/})).toHaveAttribute('aria-pressed','true');
 expect(await drawnBy(page)).toBe('device');
 await page.goto('/c/no-such-company/conversations');
 await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();
 // An answer of a newer release than the files on the page is not drawn: the address is loaded anew.
 await page.goto(home); await expect(rows(page)).toHaveCount(8);
 const asked=pagesAsked(page);
 // The route stays until the load is heard: one of `times:1` is taken off the browser as it answers, and the load's own request may go by untold.
 await page.route('**/api/screens/conversations?*',async route=>{ if(asked.length) return route.continue(); const answer=await route.fetch(); await route.fulfill({response:answer,headers:{...answer.headers(),'x-gtmworks-build':'a-newer-one'}}); });
 await rows(page).last().hover(); await rows(page).last().getByRole('button',{name:/^Archive/}).click();
 await expect.poll(()=>asked).toEqual([home]);
 await expect(rows(page)).toHaveCount(7);
 await page.unroute('**/api/screens/conversations?*');
 let failing=true;
 await page.route('**/api/screens/conversations?*',route=>failing?route.fulfill({status:503,json:{error:'screenUnread'}}):route.continue());
 await page.goto(home);
 await expect(page.getByRole('heading',{name:'Could not load this page'})).toBeVisible();
 failing=false;
 await page.getByRole('button',{name:'Try again'}).click();
 await expect(rows(page)).toHaveCount(7);
});

// #5796: to the browser an address that differs by its fragment alone is a step of its history, and no load.
test('at an address with a fragment too, an answer of a newer release loads the page, once',async({page,context})=>{
 await conversations(); await chooseDoor(context,'device'); await signIn(page,'omar@example.com',home); await page.goto(`${home}#here`); await expect(rows(page)).toHaveCount(8);
 const asked=pagesAsked(page); let reads=0;
 await page.route('**/api/screens/conversations?*',async route=>{ reads++; if(asked.length) return route.continue(); const answer=await route.fetch(); await route.fulfill({response:answer,headers:{...answer.headers(),'x-gtmworks-build':'a-newer-one'}}); });
 await rows(page).last().hover(); await rows(page).last().getByRole('button',{name:/^Archive/}).click();
 await expect.poll(()=>asked).toEqual([home]); await expect(rows(page)).toHaveCount(7);
 await expect(page).toHaveURL(new RegExp(`${home}#here$`)); expect(asked).toEqual([home]); expect(reads).toBeLessThanOrEqual(3);
});

for(const [name,width,height] of [['computer',1440,900],['phone',390,844]] as const) test(`All conversations looks the same through both doors: ${name}`,async({page,context},info)=>{
 await conversations();
 await page.setViewportSize({width,height});
 // Still: a face blinks and a time ago moves on by themselves, and neither is a door's.
 await page.emulateMedia({reducedMotion:'reduce'});
 await signIn(page,'omar@example.com',home);
 const drawn=async(door:'server'|'device')=>{
  await chooseDoor(context,door);
  await page.goto(home);
  await expect(rows(page)).toHaveCount(8);
  expect(await drawnBy(page)).toBe(door);
  return pictured(page);
 };
 const shots={server:await drawn('server'),device:await drawn('device')};
 for(const [door,body] of Object.entries(shots)) await info.attach(`${name}-${door}.png`,{body,contentType:'image/png'});
 const [one,other]=await Promise.all(Object.values(shots).map(shot=>sharp(shot).removeAlpha().raw().toBuffer()));
 expect(other).toHaveLength(one.length);
 // Two draws of the server's own page differ too, on the round edges of a face and of a button as the browser rasters them: about
 // fifty pixels by more than 2 of 255, none by more than 32. A surface or a word of another colour is hundreds.
 let far=0, some=0;
 for(let at=0;at<one.length;at+=3) { const by=Math.max(...[0,1,2].map(part=>Math.abs(one[at+part]-other[at+part]))); if(by>32) far++; if(by>2) some++; }
 expect(far,'pixels plainly different between the doors').toBe(0);
 expect(some,'pixels a little different between the doors').toBeLessThan(150);
});
