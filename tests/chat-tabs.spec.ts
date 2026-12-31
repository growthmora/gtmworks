import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5035: every chat a person opens on a computer is a tab above the chat (app/chat-tabs.tsx, lib/chat-tabs.mjs), over the real app:
// its own address, Back, a reload, closing, reopening and reordering; one kept to its person; and no more asked of the server with ten
// tabs open than with one.
const company='10000000-0000-0000-0000-000000000001', slug='pq-learning', profile=`co-${company.replaceAll('-','')}`;
const omar='20000000-0000-0000-0000-000000000001';
const arabic='خطة محتوى الموسم الجديد بكل حملاته ومنشوراته ومقاطعه القصيرة وما يتبعها';
// A chat of the Manager's, which an Administrator may open.
const theirs={id:randomUUID(),title:'The Manager\'s brief'};
const lead=randomUUID(), chats=Array.from({length:24},(_,n)=>({id:randomUUID(),title:n===0?arabic:`Plan ${n}`}));
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const now=Math.floor(Date.now()/1000)-100000;
 chats.forEach(({id,title},n)=>{
  fake.settings.sessions.set(`session-${id}`,{profile,messages:[{role:'user',content:title,timestamp:now+n*10},{role:'assistant',content:`Done with ${n}.`,timestamp:now+n*10+1}]});
  fake.settings.sessionTitles.set(`${profile}:session-${id}`,title);
 });
 fake.settings.sessions.set(`session-${theirs.id}`,{profile,messages:[{role:'user',content:theirs.title,timestamp:now},{role:'assistant',content:'Done.',timestamp:now+1}]});
 fake.settings.sessionTitles.set(`${profile}:session-${theirs.id}`,theirs.title);
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id='${omar}';
  delete from public.conversations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at) values
   ${chats.map(({id},n)=>`('${id}','${company}','${omar}','${lead}','Lead','session-${id}',to_timestamp(${now+n*10}),now())`).join(',')},
   ('${theirs.id}','${company}','20000000-0000-0000-0000-000000000002','${lead}','Lead','session-${theirs.id}',to_timestamp(${now}),now());
  insert into public.sidebar_views(person_id,company_id,view,revision) values ('${omar}','${company}','{"conversations":{"group":"day"}}',1)
   on conflict (person_id,company_id) do update set view=excluded.view;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const address=(n:number)=>`/c/${slug}/conversations/${chats[n].id}`;
const strip=(page:Page)=>page.getByRole('navigation',{name:'Open tabs'});
const tab=(page:Page,name:string)=>strip(page).getByRole('listitem').filter({has:page.getByRole('link',{name,exact:true})});
const row=(page:Page,n:number)=>page.locator(`#sb-recent a.thread-item[href$="${chats[n].id}"]`);
// The tabs in their order, the open one with a star before it.
const tabs=(page:Page)=>strip(page).getByRole('listitem').evaluateAll(all=>all.map(one=>(one.querySelector('[aria-current="page"]')?'*':'')+one.querySelector('.chat-tab__t')!.textContent));
const shows=(page:Page,order:string[])=>expect.poll(()=>tabs(page).catch(()=>[]),{timeout:20000}).toEqual(order);
const drawn=(page:Page,n:number)=>expect(page.getByText(`Done with ${n}.`)).toBeVisible({timeout:20000});

test('at 1440 px a chat opens in a tab, closes, reopens and moves, and the tabs come back after a reload, for their own person alone',async({page})=>{
 test.setTimeout(150000);
 await page.setViewportSize({width:1440,height:900});
 // A chat outside the list's twenty newest, opened by its link, has its whole title on its tab, cut with "…" and said on hover.
 await signIn(page,'omar@example.com',address(0));
 await shows(page,[`*${arabic}`]); await expect(row(page,0)).toHaveCount(0);
 await expect(strip(page).getByRole('link',{name:arabic})).toHaveAttribute('title',arabic);
 expect(await strip(page).locator('.chat-tab__t').evaluate(title=>title.scrollWidth>title.clientWidth&&getComputedStyle(title).textOverflow)).toBe('ellipsis');
 // Opened from the list, each in a tab of its own; pressed again, its row goes to the tab it has.
 await row(page,23).click(); await drawn(page,23); await row(page,22).click(); await drawn(page,22);
 await shows(page,[arabic,'Plan 23','*Plan 22']);
 await row(page,23).click(); await expect(page).toHaveURL(address(23)); await shows(page,[arabic,'*Plan 23','Plan 22']);
 // Back and Forward go between them, and a reload keeps them and their order.
 await page.goBack(); await expect(page).toHaveURL(address(22)); await shows(page,[arabic,'Plan 23','*Plan 22']);
 await page.goForward(); await expect(page).toHaveURL(address(23)); await shows(page,[arabic,'*Plan 23','Plan 22']);
 await page.reload(); await drawn(page,23); await shows(page,[arabic,'*Plan 23','Plan 22']);

 // "+" opens one new chat, whose tab becomes the Conversation's with its first message.
 await strip(page).getByRole('link',{name:'New chat'}).click(); await shows(page,[arabic,'Plan 23','Plan 22','*New chat']);
 await page.locator('.composer__input').click(); await page.keyboard.press('Alt+KeyT'); await shows(page,[arabic,'Plan 23','Plan 22','*New chat']);
 await page.locator('.composer__input').fill('Write the spring brief'); await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000}); await expect.poll(async()=>(await tabs(page)).length).toBe(4);
 await expect.poll(async()=>(await tabs(page))[3],{timeout:30000}).toMatch(/^\*.*[Ss]pring brief/);
 const brief=(await tabs(page))[3].slice(1);

 // Closed from the keyboard, its ×, and a middle press; reopened one by one, each where it was.
 await page.keyboard.press('Alt+KeyW'); await shows(page,[arabic,'*Plan 23','Plan 22']); await expect(page).toHaveURL(address(23));
 await tab(page,arabic).click({button:'middle'}); await shows(page,['*Plan 23','Plan 22']);
 await tab(page,'Plan 23').getByRole('button',{name:'Close Plan 23'}).click(); await shows(page,['*Plan 22']); await drawn(page,22);
 await page.keyboard.press('Alt+Shift+KeyT'); await shows(page,['*Plan 23','Plan 22']);
 await page.keyboard.press('Alt+Shift+KeyT'); await shows(page,[`*${arabic}`,'Plan 23','Plan 22']);
 await page.keyboard.press('Alt+Shift+KeyT'); await shows(page,[arabic,'Plan 23','Plan 22',`*${brief}`]);
 // Nothing was stopped, archived or deleted by it.
 await expect(row(page,23)).toBeVisible();

 // Moved by the mouse and by the keyboard, which says the new place; the order is kept.
 await tab(page,'Plan 22').dragTo(tab(page,arabic),{targetPosition:{x:8,y:14}}); await shows(page,['Plan 22',arabic,'Plan 23',`*${brief}`]);
 await tab(page,'Plan 23').getByRole('link').focus(); await page.keyboard.press('Alt+ArrowLeft'); await shows(page,['Plan 22','Plan 23',arabic,`*${brief}`]);
 await expect(strip(page).getByRole('status')).toHaveText('Plan 23 is now tab 2 of 4');
 await page.reload(); await shows(page,['Plan 22','Plan 23',arabic,`*${brief}`]);

 // They stay above another page too, which has no tab of its own (#5171).
 await page.goto(`/c/${slug}/agents`); await expect(page.getByRole('heading',{name:'Agents'}).first()).toBeVisible(); await shows(page,['Plan 22','Plan 23',arabic,brief]);
 await tab(page,'Plan 22').getByRole('link').click(); await shows(page,['*Plan 22','Plan 23',arabic,brief]); await expect(page).toHaveURL(address(22));

 // Renamed, its tab is; archived by its row's Done, its tab goes, and so does one deleted while it is not on screen.
 const menu=async(n:number,item:string)=>{ await row(page,n).click({button:'right'}); await page.getByRole('menuitem',{name:item,exact:true}).click(); };
 await menu(23,'Rename'); const name=page.getByRole('dialog',{name:'Rename the conversation'}).getByLabel('Name'); await name.fill('Launch week'); await name.press('Enter');
 await shows(page,['*Plan 22','Launch week',arabic,brief]);
 await menu(23,'Done'); await shows(page,['*Plan 22',arabic,brief]);
 await laneRunAsync(`delete from public.conversations where id='${chats[0].id}'`); await shows(page,['*Plan 22',brief]);

 // Another person's chat, which the Administrator's own list does not hold, has its title too.
 await page.goto(`/c/${slug}/conversations/${theirs.id}`); await shows(page,['Plan 22',brief,`*${theirs.title}`]);
 await page.keyboard.press('Alt+KeyW'); await shows(page,['Plan 22',`*${brief}`]);

 // A person who goes from New agent to a new chat while the first message is still on its way is left there, and finds that chat empty.
 await page.goto(`/c/${slug}/chat?new=agent`); await shows(page,['Plan 22',brief,'*New agent']);
 let answer=()=>{}; const held=new Promise<void>(done=>{ answer=done; }); let sent=0;
 await page.route('**/api/conversations',async route=>{ if(route.request().method()!=='POST') return route.continue(); sent++; await held; await route.continue(); });
 await page.locator('.composer__input').fill('An agent for the autumn list'); await page.keyboard.press('Enter'); await expect.poll(()=>sent).toBe(1);
 await strip(page).getByRole('link',{name:'New chat'}).click(); await shows(page,['Plan 22',brief,'New agent','*New chat']);
 answer(); await expect.poll(async()=>(await tabs(page))[2],{timeout:30000}).toMatch(/autumn list/); await page.unrouteAll({behavior:'wait'});
 expect(await tabs(page)).toHaveLength(4); await expect(page).toHaveURL(`/c/${slug}/chat`); await expect(page.locator('.empty-chat')).toBeVisible();
 for(const place of [3,2]) await strip(page).getByRole('listitem').nth(place).click({button:'middle'});
 await expect.poll(async()=>(await tabs(page)).length).toBe(2);

 // Another person on the same browser finds none of them, and the first person finds theirs again.
 const session=await page.context().storageState(); await page.context().clearCookies();
 await signIn(page,'manager@example.com',`/c/${slug}/team/${lead}`); await shows(page,['*Lead · Team']);
 await page.context().clearCookies(); await page.context().addCookies(session.cookies);
 await page.goto(address(22)); await shows(page,['*Plan 22',brief]);
});

test('ten tabs open ask the server for no more than one does: the same open streams and the same repeated requests',async({page})=>{
 test.setTimeout(150000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',address(10));
 await shows(page,['*Plan 10']);
 // Each of the ten has a Turn open meanwhile (the fake Engine holds it at its first model call), so each would have something to follow live.
 const say=async(n:number)=>{ await page.goto(address(n)); await drawn(page,n); await page.locator('.composer__input').fill('DELAY 600\nREPLY once more'); await page.keyboard.press('Enter'); await expect(page.getByRole('button',{name:'Stop Lead'})).toBeVisible({timeout:20000}); };
 for(let n=10;n<20;n++) await say(n);
 await expect.poll(async()=>(await tabs(page)).length).toBe(10);
 // Boards take the place of three of them (#5171), a Plan board, a Kanban board and a whiteboard, each opened as a person opens it.
 const made=async(path:string,body:object)=>{ const answer=await page.request.post(path,{data:body,headers:{origin:new URL(page.url()).origin}}); expect(answer.ok(),await answer.text()).toBe(true); return (await answer.json()).id as string; };
 const boards=[`plan/b/${await made(`/c/${slug}/plan/addon/api/boards`,{name:'Spring plan',visibility:'company'})}`,'work/kanban?board=default',`work/whiteboards/${await made('/api/whiteboards',{company})}`];
 for(const n of [10,11,12]) await strip(page).locator(`[data-tab="conversations/${chats[n].id}"]`).click({button:'middle'});
 for(const key of boards) { await page.goto(`/c/${slug}/${key}`); await expect(strip(page).locator(`[data-tab="${key}"] > a[aria-current="page"]`)).toBeVisible({timeout:20000}); }
 await page.goto(address(19)); await drawn(page,19); await expect.poll(async()=>(await tabs(page)).length).toBe(10);
 const all=await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('gtmworks.chat-tabs.')&&!key.endsWith('.agreed')));

 // From a reload of the same chat, over three of the side panel's polls: what is asked again and again, and what stays open.
 const watched=async()=>{
  const asked:string[]=[], urls:string[]=[], out=new Set<object>(), sockets=new Set<object>(); const stays=new Set<string>();
  const path=(url:string)=>new URL(url).pathname;
  const on=(request:{url:()=>string})=>{ out.add(request); asked.push(path(request.url())); urls.push(request.url().slice(new URL(request.url()).origin.length)); }, off=(request:object)=>{ out.delete(request); };
  const socket=(one:{url:()=>string,on:(event:'close',then:()=>void)=>unknown})=>{ sockets.add(one); one.on('close',()=>sockets.delete(one)); };
  page.on('request',on); page.on('requestfinished',off); page.on('requestfailed',off); page.on('websocket',socket);
  // Counted from the moment the new page takes the old one's place: until then the old one goes on reading, and the browser never says
  // that those reads ended (155 of 155, and none of the new page's 340).
  const replaced=page.waitForEvent('framenavigated',frame=>frame===page.mainFrame()).then(()=>{ out.clear(); sockets.clear(); asked.length=0; urls.length=0; });
  await page.reload(); await replaced; await expect(page.getByRole('button',{name:'Stop Lead'})).toBeVisible({timeout:20000});
  const polls=()=>asked.filter(one=>one==='/api/sidebar').length;
  // The page's own first reads are over once two polls pass with none of them: the Agent's Activity reads its rows a few at a time.
  await expect.poll(()=>asked.slice(asked.lastIndexOf('/api/reads')+1).filter(one=>one==='/api/sidebar').length,{timeout:40000}).toBeGreaterThanOrEqual(2);
  asked.length=0; const began=new Set(out);
  await expect.poll(polls,{timeout:30000}).toBeGreaterThanOrEqual(3);
  for(const one of out) if(began.has(one)) stays.add(path((one as {url:()=>string}).url()));
  const open=[...out].filter(one=>began.has(one)).length+sockets.size;
  page.off('request',on); page.off('requestfinished',off); page.off('requestfailed',off); page.off('websocket',socket);
  const polled=asked.slice(0,asked.lastIndexOf('/api/sidebar')+1);
  return {open,urls,stays:[...stays],repeated:Object.fromEntries([...new Set(polled)].sort().map(one=>[one,polled.filter(each=>each===one).length]))};
 };
 const ten=await watched(); await expect.poll(async()=>(await tabs(page)).length).toBe(10);
 await page.evaluate(([stored,only])=>{ for(const [key,value] of stored) { const kept=JSON.parse(value); localStorage.setItem(key,JSON.stringify({tabs:kept.tabs.filter((tab:{key:string})=>tab.key.endsWith(only)),closed:[]})); } },[all,chats[19].id] as const);
 const one=await watched(); await shows(page,['*Plan 19']);
 console.log(`ten tabs ${JSON.stringify({...ten,urls:ten.urls.length})}\none tab ${JSON.stringify({...one,urls:one.urls.length})}`);
 expect(ten.open,'a Turn is followed live').toBeGreaterThan(0);
 expect([ten.open,ten.stays]).toEqual([one.open,one.stays]);
 // Only the side panel's poll names the boards: nothing else asks for one that is not on screen (#5171).
 const others=boards.map(key=>key.split(/[/=]/).at(-1)!).filter(board=>board!=='default');
 expect(ten.urls.filter(url=>!url.startsWith('/api/sidebar?')&&(others.some(other=>url.includes(other))||/^\/api\/(board|whiteboards)\b/.test(url)))).toEqual([]);
 // A timer of its own may fall just inside the three polls or just outside them; a tab that asked for itself would add nine.
 for(const path of new Set([...Object.keys(ten.repeated),...Object.keys(one.repeated)])) expect(Math.abs((ten.repeated[path]??0)-(one.repeated[path]??0)),path).toBeLessThanOrEqual(1);
});

test('at 390 px no strip shows, and the list stays the way between chats',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true}); const page=await context.newPage();
 try {
  await signIn(page,'omar@example.com',address(8)); await drawn(page,8);
  await expect(page.locator('.chat-tabs')).toHaveCount(0);
  await page.locator('.mobile-menu').click(); await row(page,9).click(); await drawn(page,9);
  await expect(page.locator('.chat-tabs')).toHaveCount(0);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('gtmworks.chat-tabs.')))).toEqual([]);
 } finally { await context.close(); }
});
