import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { lane } from './lane.mjs';
import { signIn } from './sign-in';
import { moveServerClockOn } from './server-time';
import { pageRequests } from './page-quiet';

// Spec #831 (#840): an open board follows its Company's Engine live. A Card an Agent or another Member moves on the fake
// Engine moves on the open board within a second, and a comment shows on it, with no reload; the board's changes come
// through gtmworks's own web server (/api/board/events, ADR 0060), never from the Engine, and no frame the browser gets
// holds the Engine's key or address. A board of Company A hears nothing of Company B's Engine. With the Engine's stream
// cut the board reads again on its slow timer, and takes the stream up again when it returns. A person whose membership
// ended stops receiving changes without reloading.
const rs='10000000-0000-0000-0000-000000000001', aleem='10000000-0000-0000-0000-000000000003';
const viewer='20000000-0000-0000-0000-000000000004';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
// Company B's own Engine, at a loopback address of its own (its record is pointed there).
let other:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 other=await fakeHermes({host:`127.0.0.${130+lane}`,port:8642,managementPort:9119});
 await laneRunAsync(`do $$ begin
   update public.company_engines set address='http://127.0.0.${130+lane}:8642' where id=(select engine_id from public.companies where id='${aleem}');
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${rs}','Ads',false,'${adsProfile}');
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${rs}','${viewer}','${ads}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); await other?.close(); });

const board=(page:Page)=>page.locator('#board-cols');
const inColumn=(page:Page,column:string,id:string)=>board(page).locator(`.col[data-column="${column}"] [data-card="${id}"]`);
// Every socket the page opens, with each text frame it was sent.
function sockets(page:Page) {
 const opened:{url:string,frames:string[],closed:boolean}[]=[];
 page.on('websocket',socket=>{
  const one={url:socket.url(),frames:[] as string[],closed:false}; opened.push(one);
  socket.on('framereceived',frame=>{ if(typeof frame.payload==='string') one.frames.push(frame.payload); });
  socket.on('close',()=>{ one.closed=true; });
 });
 const boards=()=>opened.filter(one=>new URL(one.url).pathname==='/api/board/events');
 return {opened,boards,frames:()=>boards().flatMap(one=>one.frames)};
}
const said=(frames:string[],match:(message:{stream?:string,changed?:string[]})=>boolean)=>frames.some(frame=>{ try { return match(JSON.parse(frame)); } catch { return false; } });

test('a Card moved on the Engine moves on an open board within a second, and a comment shows on it, with no reload',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'December ad copy',status:'ready',assignee:adsProfile});
 const seen=sockets(page);
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await expect(inColumn(page,'ready',card.id)).toBeVisible();
 await expect.poll(()=>said(seen.frames(),message=>message.stream==='open')).toBe(true);
 let reloaded=false;
 // The page asked for again, not an address the page itself wrote, which 'framenavigated' says as well (#5278).
 page.on('request',request=>{ if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) reloaded=true; });
 // An Agent starts on it.
 const moved=Date.now();
 const beforeRunning=seen.frames().length;
 kanban.move(card.id,'running');
 await expect(inColumn(page,'running',card.id)).toBeVisible({timeout:1000});
 // The server's own word of that change has come too (the page may have drawn it from a read of its own first), so no
 // check of the membership it made before sending it is still on its way.
 await expect.poll(()=>said(seen.frames().slice(beforeRunning),message=>message.changed?.includes(card.id)===true)).toBe(true);
 expect(Date.now()-moved).toBeLessThan(1000);
 // Working is what the Running column says (#4457): the tile's name keeps it, and no symbol repeats it.
 await expect(inColumn(page,'running',card.id)).toHaveAccessibleName(/Working on it now/);
 // Another Member comments on it.
 kanban.comment(card.id,'Mona','Use the new price.');
 await expect(inColumn(page,'running',card.id).locator('.kt-m')).toHaveText('1',{timeout:1000});
 expect(reloaded).toBe(false);
 // The board's socket is gtmworks's own; nothing the browser was sent on it holds the Engine's key or address.
 expect(seen.opened.length).toBeGreaterThan(0);
 for(const one of seen.opened) expect(new URL(one.url).host,one.url).toBe(new URL(page.url()).host);
 for(const leak of [fake.settings.key,fake.address,fake.managementAddress,new URL(fake.managementAddress).host,adsProfile,rsProfile,'Use the new price.'])
  expect(seen.frames().some(frame=>frame.includes(leak)),leak).toBe(false);
});

test('a board of Company A receives no change of Company B',async({page})=>{
 const seen=sockets(page);
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await expect.poll(()=>said(seen.frames(),message=>message.stream==='open')).toBe(true);
 const theirs=other.settings.kanban.task({title:'Aleem’s own launch plan',status:'ready'});
 other.settings.kanban.move(theirs.id,'running');
 const mine=fake.settings.kanban.task({title:'Weekly report',status:'ready',assignee:adsProfile});
 await expect(inColumn(page,'ready',mine.id)).toBeVisible({timeout:1000});
 // The board's first read can still be on its way when the Card is made and show it before the change does; the
 // change for the reader's own Company comes all the same.
 await expect.poll(()=>said(seen.frames(),message=>message.changed?.includes(mine.id)===true),{timeout:1000}).toBe(true);
 expect(seen.frames().some(frame=>frame.includes(theirs.id))).toBe(false);
 await expect(board(page).getByText('Aleem’s own launch plan')).toHaveCount(0);
});

test('with the Engine\'s stream cut the board still updates on its slow timer, and takes the stream up again when it returns',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Google Ads numbers for October',status:'ready',assignee:adsProfile});
 const seen=sockets(page);
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 // Every timer of the page from here on is the test's, so the slow read comes when the test moves the clock.
 // The words of the page's socket since the reload: the one opened before it said its own.
 const reloaded=seen.boards().length;
 // The page reads the whole board again when its stream says it is open (#2439): that read must have landed before the
 // card moves, or it brings the move in itself.
 const boardReads=await pageRequests(page,url=>url.pathname==='/api/board');
 await page.clock.install(); await page.reload();
 const sinceReload=()=>seen.boards().slice(reloaded).flatMap(one=>one.frames);
 await expect(inColumn(page,'ready',card.id)).toBeVisible();
 await expect.poll(()=>said(sinceReload(),message=>message.stream==='open')).toBe(true);
 await boardReads.quiet('the board\'s reads');
 const beforeCut=sinceReload().length;
 fake.settings.kanbanStreamDown=true;
 try {
  // The stream is down once the server says so after the cut, never on a word it said before.
  await expect.poll(()=>said(sinceReload().slice(beforeCut),message=>message.stream==='down')).toBe(true);
  const refused=fake.settings.kanbanRefused;
  kanban.move(card.id,'blocked');
  // No change comes while the stream is down: the server tries the Engine's stream again and is refused, and the page
  // still draws the card where it was; the slow timer reads the board again.
  await expect.poll(()=>fake.settings.kanbanRefused,{timeout:30_000}).toBeGreaterThan(refused);
  await expect(inColumn(page,'ready',card.id)).toBeVisible();
  const read=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/board');
  await page.clock.fastForward(31_000);
  expect((await read).status()).toBe(200);
  await expect(inColumn(page,'blocked',card.id)).toBeVisible();
 } finally { fake.settings.kanbanStreamDown=false; }
 // The web server follows the Engine's stream again on its own, and the board goes back to it.
 const before=seen.frames().length;
 await expect.poll(()=>said(seen.frames().slice(before),message=>message.stream==='open'),{timeout:20_000}).toBe(true);
 kanban.move(card.id,'ready');
 await expect(inColumn(page,'ready',card.id)).toBeVisible({timeout:1000});
});

test('a person whose membership ended stops receiving the board\'s changes without reloading',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Meta campaign for the course',status:'ready',assignee:adsProfile});
 const seen=sockets(page);
 await signIn(page,'viewer@example.com','/c/rs-learning/work/kanban');
 await expect(inColumn(page,'ready',card.id)).toBeVisible();
 await expect.poll(()=>said(seen.frames(),message=>message.stream==='open')).toBe(true);
 const beforeRunning=seen.frames().length;
 kanban.move(card.id,'running');
 await expect(inColumn(page,'running',card.id)).toBeVisible({timeout:1000});
 // The server's own word of that change has come too (the page may have drawn it from a read of its own first), so no
 // check of the membership it made before sending it is still on its way.
 await expect.poll(()=>said(seen.frames().slice(beforeRunning),message=>message.changed?.includes(card.id)===true)).toBe(true);
 await laneRunAsync(`update public.members set removed_at=now() where company_id='${rs}' and person_id='${viewer}';`);
 try {
  // Membership is asked again before a change is sent once two seconds passed on the server's clock.
  await moveServerClockOn(2500);
  const after=seen.frames().length;
  kanban.move(card.id,'done');
  await expect.poll(()=>seen.boards().every(one=>one.closed)).toBe(true);
  expect(said(seen.frames().slice(after),message=>message.changed?.includes(card.id)===true)).toBe(false);
  await expect(inColumn(page,'done',card.id)).toHaveCount(0);
 } finally { await laneRunAsync(`update public.members set removed_at=null where company_id='${rs}' and person_id='${viewer}';`); }
});
