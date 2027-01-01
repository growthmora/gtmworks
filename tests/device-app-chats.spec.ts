import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { chooseDoor, pictured } from './doors';
import { laneHermes } from './lane-hermes';
import { framesDrawn, pageRequests } from './page-quiet';
import { settled } from './settled';
import { signIn } from './sign-in';

// A Conversation, a new chat and the Team chat in the Device app (#5791, ADR 0115). That each does what it did is its own specs' to
// say, run through both doors (tests/doors.ts); here is what is between them, and what both doors draw.
const company='10000000-0000-0000-0000-000000000001', owner='20000000-0000-0000-0000-000000000001', viewer='20000000-0000-0000-0000-000000000004', at='/c/pq-learning';
const lead='a5791000-0000-0000-0000-000000000001', scout='a5791000-0000-0000-0000-000000000002', profile=`co-${company.replaceAll('-','')}`, other=`ag-${scout.replaceAll('-','')}`;
const long='c5791000-0000-0000-0000-000000000001', short='c5791000-0000-0000-0000-000000000002', seen='c5791000-0000-0000-0000-000000000003';
let fake:Awaited<ReturnType<typeof laneHermes>>;
// Its own answers to the app's requests need them seen by Playwright, which a service worker can hide (playwright.config.ts, `device`).
test.use({serviceWorkers:'block'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const [name,soul] of [[profile,'Lead'],[other,'Scout']]) fake.settings.profiles.set(name,{soul,provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const row=(id:string,person:string)=>`('${id}','${company}','${person}','${lead}','Lead','session-${id}')`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${scout}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),('${scout}','${company}','${randomUUID()}','Scout',false,'${other}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ${[row(long,owner),row(short,owner),row(seen,viewer)].join(',')};
 end $$;`);
 const now=Date.now()/1000, said=(n:number,question:string,answer:string)=>[{role:'user',content:question,timestamp:now-9000+n*2},{role:'assistant',content:answer,finish_reason:'stop',timestamp:now-8999+n*2}];
 fake.settings.sessions.set(`session-${long}`,{profile,messages:Array.from({length:20},(_,n)=>said(n,`Question ${n+1}`,`Answer ${n+1}\n\nIt runs on for a second line.`)).flat()}); fake.settings.sessionTitles.set(`${profile}:session-${long}`,'Plan of the week');
 fake.settings.sessions.set(`session-${short}`,{profile,messages:said(0,'Are we ready?','We are.')}); fake.settings.sessionTitles.set(`${profile}:session-${short}`,'One short word');
 fake.settings.sessions.set(`session-${seen}`,{profile,messages:said(0,'What is new?','Nothing yet.')}); fake.settings.sessionTitles.set(`${profile}:session-${seen}`,'Read only');
});
test.afterAll(async()=>{ await fake?.close(); });
type LiveChat={live:string,stored:string,running:boolean};
const running=()=>([...fake.settings.chat.live.values()] as LiveChat[]).filter(chat=>chat.running);
test.afterEach(()=>{ for(const chat of running()) fake.settings.chat.release(chat.live); });

/** Every page the window asks the server to draw: a document of its own, or one of Next's requests for a part. */
function pagesAsked(page:Page) {
 const asked:string[]=[];
 page.on('request',request=>{ const {pathname}=new URL(request.url());
  if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) asked.push(pathname);
  else if(request.headers().rsc) asked.push(`part of ${pathname}`); });
 return asked;
}
const drawnBy=(page:Page)=>page.evaluate(()=>[...document.scripts].some(script=>script.src.includes('/_next/static/chunks/'))?'server':'device');
const chats=(page:Page)=>page.locator('.shell-rail').getByRole('link',{name:'Chats',exact:true});
const row=(page:Page,name:string)=>page.locator('.sidebar').getByRole('link',{name:new RegExp(`^${name}`)});
const box=(page:Page)=>page.getByRole('textbox',{name:'Message',exact:true});
const said=(page:Page,words:string)=>page.locator('.transcript:not(.sk-hold):not(.transcript--first)').getByText(words,{exact:true});
const transcript=(page:Page)=>page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
const teamHead=(page:Page)=>page.locator('main .chat__h').filter({hasText:'Team chat with Lead'});

test('between the Team chat, a new chat and a Conversation no page is asked of the server but the one that starts the app',async({page,context})=>{
 await chooseDoor(context,'device');
 await signIn(page,'omar@example.com',`${at}/team/${lead}`);
 const asked=pagesAsked(page);
 await page.goto(`${at}/team/${lead}`);
 await expect(teamHead(page)).toBeVisible();
 await row(page,'New private conversation with Scout').click();
 await expect(page).toHaveURL(`${at}/chat/${scout}`); await expect(page.getByRole('heading',{name:/New chat/})).toBeVisible();
 await row(page,'One short word').click();
 await expect(page).toHaveURL(`${at}/conversations/${short}`); await expect(said(page,'We are.')).toBeVisible();
 await row(page,'Plan of the week').click();
 await expect(page).toHaveURL(`${at}/conversations/${long}`); await expect(said(page,'Question 20')).toBeVisible();
 await page.locator('#sb-recent').getByRole('link',{name:'All conversations'}).click();
 await expect(page.locator('.cv-list .cv-row')).toHaveCount(2);
 await chats(page).click(); await expect(teamHead(page)).toBeVisible();
 await page.goBack(); await page.goBack(); await expect(said(page,'Question 20')).toBeVisible();
 expect(await drawnBy(page)).toBe('device');
 expect(asked).toEqual([`${at}/team/${lead}`]);
});

for(const door of ['server','device'] as const) test(`opened, loaded again, Back and Forward keep the address, the place in a long chat and the open panel: ${door}`,async({page,context})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:600});
 await chooseDoor(context,door);
 await signIn(page,'omar@example.com',`${at}/conversations`); await page.goto(`${at}/conversations/${long}?tab=files`);
 expect(await drawnBy(page)).toBe(door);
 const files=page.getByRole('tab',{name:'Files',exact:true});
 await settled(transcript(page),'the Conversation');
 if(!await files.isVisible()) await page.getByRole('button',{name:/details/i}).first().click();
 await expect(files).toHaveAttribute('aria-selected','true');
 await page.reload();
 await expect(files).toHaveAttribute('aria-selected','true'); await expect(page).toHaveURL(`${at}/conversations/${long}?tab=files`);
 // Read some way up, then away and back.
 await settled(transcript(page),'the Conversation');
 const top=()=>transcript(page).evaluate(one=>Math.round(one.scrollTop));
 const end=await top(); expect(end).toBeGreaterThan(600);
 await transcript(page).hover(); await page.mouse.wheel(0,-500); await expect.poll(top).toBeLessThanOrEqual(end-450);
 const left=await transcript(page).evaluate(one=>{ const edge=one.getBoundingClientRect().top; return [...one.querySelectorAll('.msg')].find(message=>message.getBoundingClientRect().bottom>edge)?.textContent; });
 await row(page,'One short word').click(); await expect(said(page,'We are.')).toBeVisible();
 await page.goBack(); await expect(page).toHaveURL(`${at}/conversations/${long}?tab=files`);
 await settled(transcript(page),'the Conversation');
 await expect.poll(()=>transcript(page).evaluate(one=>{ const edge=one.getBoundingClientRect().top; return [...one.querySelectorAll('.msg')].find(message=>message.getBoundingClientRect().bottom>edge)?.textContent; })).toBe(left);
 await expect(files).toHaveAttribute('aria-selected','true');
 await page.goForward(); await expect(page).toHaveURL(`${at}/conversations/${short}`); await expect(said(page,'We are.')).toBeVisible();
});

for(const door of ['server','device'] as const) test(`a reply that is running goes on, whole and once, while the person goes to another screen and back: ${door}`,async({page,context})=>{
 test.setTimeout(120000);
 await chooseDoor(context,door);
 await signIn(page,'omar@example.com',`${at}/conversations/${short}`);
 await expect(said(page,'We are.')).toBeVisible();
 const words=`Count the shelves ${door}`;
 await box(page).fill(`${words}\nDELAY 60`); await box(page).press('Enter');
 await expect.poll(()=>running().length,{timeout:20000}).toBe(1);
 await chats(page).click(); await expect(teamHead(page)).toBeVisible();
 await row(page,'One short word').click(); await expect(page).toHaveURL(`${at}/conversations/${short}`);
 // It is still the Agent's to answer, and the message is there once.
 const asked=page.locator('.msg[data-author=person]').filter({hasText:words}), reply=page.locator('.msg[data-author=agent]').filter({hasText:`Reply to: ${words}`});
 await expect(asked).toHaveCount(1); await expect(page.getByRole('button',{name:'Stop Lead'})).toBeVisible();
 // It ends while the person is elsewhere, and is whole when they are back.
 await chats(page).click(); await expect(teamHead(page)).toBeVisible();
 for(const chat of running()) fake.settings.chat.release(chat.live);
 await expect.poll(()=>running().length).toBe(0);
 await row(page,'One short word').click();
 await expect(reply).toHaveCount(1,{timeout:20000});
 await settled(transcript(page),'the Conversation');
 await expect(asked).toHaveCount(1); await expect(reply).toHaveCount(1);
 expect(fake.settings.chat.prompts.filter((prompt:string)=>prompt.startsWith(words))).toHaveLength(1);
});

test('a new chat becomes its Conversation without loading the page again and without losing the reply',async({page,context})=>{
 test.setTimeout(120000);
 await chooseDoor(context,'device');
 await signIn(page,'omar@example.com',`${at}/chat/${scout}`);
 expect(await drawnBy(page)).toBe('device');
 await expect(box(page)).toBeVisible();
 const asked=pagesAsked(page);
 await page.evaluate(()=>{ (window as unknown as {__same:boolean}).__same=true; });
 await box(page).fill('Name three teas\nDELAY 60'); await box(page).press('Enter');
 await page.waitForURL(/\/conversations\/[0-9a-f-]+$/);
 const id=new URL(page.url()).pathname.split('/').at(-1);
 await expect(page.locator('.msg[data-author=person]')).toHaveText(/Name three teas/);
 await expect(page.getByRole('button',{name:'Stop Scout'})).toBeVisible();
 for(const chat of running()) fake.settings.chat.release(chat.live);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Reply to: Name three teas/,{timeout:30000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 expect(await page.evaluate(()=>(window as unknown as {__same?:boolean}).__same)).toBe(true);
 expect(asked).toEqual([]);
 expect(await laneRowsAsync(`select agent_id from public.conversations where id='${id}'`)).toEqual([{agent_id:scout}]);
 // Loaded again at its own address, it is the same chat.
 await page.reload(); await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Reply to: Name three teas/,{timeout:20000});
});

test('words asked for on a page of the server\'s are in the box of the chat that opens in the Device app',async({page,context})=>{
 await signIn(page,'omar@example.com',`${at}/numbers`);
 expect(await drawnBy(page)).toBe('server');
 // Turned on meanwhile in another tab.
 await chooseDoor(context,'device');
 await page.keyboard.press('ControlOrMeta+k');
 await page.getByRole('combobox',{name:'Search'}).fill('zebra budget');
 await page.getByRole('dialog',{name:'Search'}).getByRole('button',{name:/^Ask Lead about/}).click();
 await expect(page).toHaveURL(new RegExp(`${at}/chat`));
 await expect.poll(()=>drawnBy(page)).toBe('device');
 await expect(box(page)).toHaveValue(/zebra budget/); await expect(box(page)).toBeFocused();
 // Theirs once: loaded again, the chat asks for nothing.
 expect(await page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.includes('handed-on')))).toEqual([]);
});

test('Screen notes open on a phone go over to a page of the server\'s, and are seen there with Back already theirs',async({page,context})=>{
 await chooseDoor(context,'device');
 await page.setViewportSize({width:390,height:844});
 // What the page's own history says at the moment the notes' bar is first seen: 1 is a step of Back that closes them.
 await page.addInitScript(()=>{ new MutationObserver((_,seen)=>{ if(!document.querySelector('.sn-bar:not([hidden])')) return; seen.disconnect(); (window as unknown as {__back?:number}).__back=Number((history.state as Record<string,unknown>|null)?.gwOverlay)||0; }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']}); });
 await signIn(page,'omar@example.com',`${at}/conversations`);
 await expect(page.locator('.sn-layer')).toHaveCount(1);
 await page.locator('.mobile-menu').click(); await page.locator('#drawer-notes').click();
 await expect(page.locator('.sn-bar')).toBeVisible();
 await page.locator('.sn-bar [data-sn="pick"]').click();
 // Turned off meanwhile in another tab.
 await chooseDoor(context,'server');
 await page.locator('.shell-tabbar').getByRole('link',{name:'Inbox'}).click();
 await expect(page).toHaveURL(`${at}/approvals`); await expect(page.locator('.sn-bar')).toBeVisible();
 expect(await drawnBy(page)).toBe('server');
 expect(await page.evaluate(()=>(window as unknown as {__back?:number}).__back)).toBe(1);
 await page.goBack();
 await expect(page.locator('.sn-bar')).toBeHidden(); await expect(page).toHaveURL(`${at}/approvals`);
});

test('empty, refused and failed, on a phone too, each says so in the Device app',async({page,context,clientErrors},info)=>{
 clientErrors.expect({source:'error-page',message:/screens\/(conversation|new-chat|team-chat) was answered with status 503/});
 test.setTimeout(150000);
 const shot=async(name:string)=>{ expect(await drawnBy(page)).toBe('device'); await info.attach(name,{body:await page.screenshot({animations:'disabled',caret:'hide'}),contentType:'image/png'}); };
 await chooseDoor(context,'device');
 // A Viewer reads their own Conversation and writes nowhere; another person's is not found.
 await signIn(page,'viewer@example.com',`${at}/team/${lead}`);
 for(const [width,height,on] of [[1440,900,''],[390,844,'-390']] as const) {
  await page.setViewportSize({width,height});
  await page.goto(`${at}/team/${lead}`);
  await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Lead'})).toBeVisible();
  await settled(transcript(page),'the Team chat').catch(()=>{});
  await shot(`empty${on}.png`);
  await page.goto(`${at}/chat/${lead}`);
  await expect(page.getByRole('note').filter({hasText:/view/i}).first()).toBeVisible();
  await shot(`refused${on}.png`);
  await page.goto(`${at}/conversations/${short}`);
  await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();
  await shot(`missing${on}.png`);
  for(const [path,read,drawn] of [[`conversations/${seen}`,'conversation',said(page,'Nothing yet.')],[`chat/${lead}`,'new-chat',page.getByRole('heading',{name:/New chat/})],[`team/${lead}`,'team-chat',page.locator('main .chat__h').filter({hasText:'Team chat with Lead'})]] as const) {
   let failing=true;
   await page.route(`**/api/screens/${read}?*`,route=>failing?route.fulfill({status:503,json:{error:'screenUnread'}}):route.continue());
   await page.goto(`${at}/${path}`);
   await expect(page.getByRole('heading',{name:'Could not load this page'})).toBeVisible();
   if(read==='conversation') await shot(`failed${on}.png`);
   failing=false;
   await page.getByRole('button',{name:'Try again'}).click();
   await expect(drawn).toBeVisible();
   await page.unroute(`**/api/screens/${read}?*`);
  }
  // The Conversation is there and its messages are not: the chat says that itself.
  fake.settings.messagesFail=()=>true;
  try {
   await page.evaluate(()=>sessionStorage.clear()); await page.goto(`${at}/conversations/${seen}`);
   await expect(page.locator('[data-outcome=unread]')).toBeVisible({timeout:20000});
   await shot(`unread${on}.png`);
  } finally { fake.settings.messagesFail=()=>false; }
  await expect(said(page,'Nothing yet.')).toBeVisible({timeout:20000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 }
});

const looks:[string,string,(page:Page)=>Promise<unknown>][]=[
 ['a Conversation',`conversations/${long}`,page=>expect(said(page,'Question 20')).toBeVisible()],
 ['a new chat',`chat/${scout}`,page=>expect(box(page)).toBeVisible()],
 ['the Team chat',`team/${scout}`,page=>expect(box(page)).toBeVisible()],
];
for(const [name,path,drawn] of looks) test(`${name} looks the same through both doors, on a computer and on a phone`,async({page,context},info)=>{
 // Still: a face blinks and a time ago moves on by themselves, and neither is a door's.
 await page.emulateMedia({reducedMotion:'reduce'});
 await signIn(page,'omar@example.com',`${at}/${path}`);
 // A chat holds its live read open for good.
 const {quiet}=await pageRequests(page,url=>!url.pathname.endsWith('-live'));
 for(const [width,height] of [[1440,900],[390,844]]) {
  await page.setViewportSize({width,height});
  const shots:Buffer[]=[], titles:string[]=[];
  for(const door of ['server','device'] as const) {
   await chooseDoor(context,door);
   await page.goto(`${at}/${path}`);
   await drawn(page);
   expect(await drawnBy(page)).toBe(door);
   // The Agent's details beside it read theirs one after the other: the use of its tokens, and how full each Conversation listed is.
   if(width>=1024) {
    await expect(page.locator('#details .agent-use__figures')).toBeVisible(); await expect(page.locator('#details .agent-convos')).not.toHaveAttribute('aria-busy');
    await expect(page.locator('#details').getByText(/of 200k tokens/)).toHaveCount(await page.locator('#details .agent-convo').count());
   }
   const shot=await pictured(page,()=>quiet(`the page of the ${door}`)); titles.push(await page.title());
   await info.attach(`${width}-${door}.png`,{body:shot,contentType:'image/png'}); shots.push(shot);
  }
  expect(titles[1],'the title of the window').toBe(titles[0]);
  const [one,two]=await Promise.all(shots.map(shot=>sharp(shot).removeAlpha().raw().toBuffer()));
  expect(two).toHaveLength(one.length);
  // As tests/device-app.spec.ts counts them: the round edges of a face are rastered a little differently from draw to draw.
  let far=0, some=0;
  for(let from=0;from<one.length;from+=3) { const by=Math.max(...[0,1,2].map(part=>Math.abs(one[from+part]-two[from+part]))); if(by>32) far++; if(by>2) some++; }
  expect(far,`pixels plainly different between the doors at ${width}`).toBe(0);
  expect(some,`pixels a little different between the doors at ${width}`).toBeLessThan(150);
 }
});

test('a new chat and a long Team chat, opened, loaded again, Back and Forward, keep the same address, place and panel through both doors',async({page,context})=>{
 test.setTimeout(150000);
 await page.setViewportSize({width:1440,height:600});
 await signIn(page,'omar@example.com',`${at}/team/${scout}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Scout'})).toBeVisible();
 const chat=fake.settings.botChats.get(other)!, messages=fake.settings.sessions.get(chat.id)!.messages, first=messages.length;
 for(let n=1;n<=30;n++) messages.push({role:'assistant',content:`Line ${n}\n\nIt runs on for a second line.`,finish_reason:'stop',timestamp:Date.now()/1000-1000+n});
 const topmost=()=>transcript(page).evaluate(one=>{ const edge=one.getBoundingClientRect().top; return [...one.querySelectorAll('.msg')].find(message=>message.getBoundingClientRect().bottom>edge)?.textContent; });
 const panel=()=>page.locator('#details').getByRole('tab',{selected:true}).textContent();
 const files=page.getByRole('tab',{name:'Files',exact:true});
 const found:Record<string,unknown[]>={};
 try {
  for(const door of ['server','device'] as const) {
   const now=found[door]=[] as unknown[]; const note=async(where:string)=>now.push([where,new URL(page.url()).pathname+new URL(page.url()).search,await panel(),await topmost()]);
   await chooseDoor(context,door); await page.evaluate(()=>sessionStorage.clear());
   await page.goto(`${at}/team/${scout}`); expect(await drawnBy(page)).toBe(door);
   await expect(said(page,'Line 30')).toBeInViewport(); await note('the Team chat opened');
   await page.reload(); await expect(said(page,'Line 30')).toBeInViewport(); await note('the Team chat loaded again');
   await transcript(page).hover(); await page.mouse.wheel(0,-900); await expect(said(page,'Line 30')).not.toBeInViewport();
   await page.goto(`${at}/chat/${scout}?tab=files`); expect(await drawnBy(page)).toBe(door);
   await expect(files).toHaveAttribute('aria-selected','true');
   await page.reload(); await expect(files).toHaveAttribute('aria-selected','true');
   now.push(['a new chat loaded again',new URL(page.url()).search]);
   await row(page,'One short word').click(); await expect(said(page,'We are.')).toBeVisible();
   await page.goBack(); await expect(page).toHaveURL(`${at}/chat/${scout}?tab=files`); await expect(files).toHaveAttribute('aria-selected','true');
   await page.goBack(); await expect(page).toHaveURL(`${at}/team/${scout}`); await expect(said(page,'Line 30')).toBeInViewport(); await framesDrawn(page); await note('Back to the Team chat');
   await page.goForward(); await expect(page).toHaveURL(`${at}/chat/${scout}?tab=files`); await expect(files).toHaveAttribute('aria-selected','true');
  }
 } finally { messages.splice(first); }
 expect(found.device).toEqual(found.server);
});
