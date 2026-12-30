import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { openNavigation, signIn } from './sign-in';
import { consoleErrors, expectNoFaults, faultsIn, measureScrolled, type Fault } from './layout-walk';

// #4436: the side panel gives its room to the Conversations. It is wider and dragged by its edge, its quiet parts are short,
// and a phone's menu opens on the Conversations. Measured as a person meets it: a chat with the Agent's details beside it.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const slug='pq-learning';
// Long ones in both languages, the first of the list after Lead (the database orders them by name).
const names=['A senior international partnerships and lifecycle marketing manager','Content and seasonal ad campaigns manager of the home market','Critic','Distribution & Analytics',...Array.from({length:13},(_,at)=>`Helper ${at+1}`)];
const agents=['Lead',...names].map((name,at)=>{ const id=randomUUID(); return {id,name,profile:at?`ag-${id.replaceAll('-','')}`:`co-${company.replaceAll('-','')}`}; });
let fake:Awaited<ReturnType<typeof laneHermes>>;
const add=(list:typeof agents)=>laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ${list.map(({id,name,profile})=>`('${id}','${company}',gen_random_uuid(),'${name}',${name==='Lead'},'${profile}')`).join(',')} on conflict do nothing`);
const five=agents.slice(0,5), rest=agents.slice(5);
const sidebar=(page:Page)=>page.locator('#sidebar');
const chat=`/c/${slug}/chat/${agents[0].id}`;

test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await giveSharedSpace(fake,company);
 for(const {profile} of agents) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await add(five);
 // Twelve Conversations with them: three finished since they were read, the rest read.
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${agents[0].profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  delete from public.conversations where company_id='${company}';
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,created_at,last_message_at,read_at) values ${Array.from({length:12},(_,at)=>`(gen_random_uuid(),'${company}','${omar}','${five[at%5].id}','${five[at%5].name}',now()-interval '${at*300+5} minutes',now()-interval '${at*300+5} minutes',${at<3?'null':'now()'})`).join(',')}`);
});

test.afterAll(async()=>{ await fake?.close(); });

// The width of a part, whole pixels, and how many of the list's rows a person sees whole before scrolling: above the drawer's
// foot on a phone, and the window's end.
const width=async(page:Page,part:string)=>Math.round((await page.locator(part).boundingBox())!.width);
const wholeRows=(page:Page)=>page.evaluate(()=>{ const list=document.querySelector('#sidebar .sb-scroll')!.getBoundingClientRect(); const end=Math.min(list.bottom,innerHeight);
 return [...document.querySelectorAll('#sb-recent .thread-row')].filter(row=>{ const box=row.getBoundingClientRect(); return box.height>0&&box.top>=list.top&&box.bottom<=end; }).length; });
const listed=async(page:Page)=>{ await openNavigation(page); await expect(sidebar(page).locator('#sb-recent .thread-row').first()).toBeVisible({timeout:20000}); await expect(sidebar(page).locator('.prj-sec')).not.toHaveAttribute('aria-busy','true'); };

test('on a computer the panel is 300 px from 1280 up and 248 below, the chat keeps its 720 px column, and seven rows are whole at rest',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chat);
 await listed(page);
 await expect(page.locator('#details')).toBeVisible();
 for(const [size,panel,details,rows] of [[{width:1440,height:900},300,276,7],[{width:1366,height:768},300,264,5],[{width:1280,height:800},300,264,5],[{width:1920,height:1080},300,320,7],[{width:1279,height:800},248,300,5]] as const) {
  await page.setViewportSize(size);
  await expect.poll(()=>width(page,'#sidebar'),{message:`the panel at ${size.width}`}).toBe(panel);
  expect(await width(page,'#details'),`the Agent's details at ${size.width}`).toBe(details);
  if(size.width>=1440) expect(await width(page,'.composer'),`the chat's column at ${size.width}`).toBe(720);
  await expect.poll(()=>wholeRows(page),{message:`whole rows at ${size.width}`}).toBeGreaterThanOrEqual(rows);
 }
 await page.setViewportSize({width:1440,height:900});
 // An Agent is one line, its pen under the pointer; no project leaves Projects its head and its +.
 const mine=sidebar(page).locator('.agent-cell').filter({hasText:'Critic'});
 expect((await mine.boundingBox())!.height).toBe(28);
 await expect(mine.locator('.agent-cell__pen')).toHaveCSS('opacity','0');
 await mine.hover();
 await expect(mine.locator('.agent-cell__pen')).toHaveCSS('opacity','1');
 await expect(sidebar(page).locator('.prj-sec').getByRole('button')).toHaveCount(1);
 expect(await sidebar(page).locator('.prj-sec').evaluate(node=>node.getBoundingClientRect().height)).toBe(28);
});

test('the edge drags the panel, the width stays after a reload with no jump, and a double-click gives it back',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chat);
 await listed(page);
 const edge=page.getByRole('separator',{name:'Side panel width'});
 const box=(await edge.boundingBox())!;
 const drag=async(by:number)=>{ await page.mouse.move(box.x+4,400); await page.mouse.down(); await page.mouse.move(box.x+4+by/2,400); await page.mouse.move(box.x+4+by,400); };
 await drag(400);
 await expect(edge).toHaveAttribute('aria-valuenow','420');
 await page.mouse.move(box.x+4+60,400);
 await expect(edge).toHaveAttribute('aria-valuenow','360');
 await page.mouse.up();
 // Every width the panel has from the first frame that draws it.
 await page.addInitScript(()=>{ const seen=new Set<number>(); Object.assign(window,{__widths:seen}); const look=()=>{ const panel=document.querySelector<HTMLElement>('#sidebar'); if(panel?.offsetWidth) seen.add(panel.offsetWidth); requestAnimationFrame(look); }; look(); });
 await page.reload();
 await listed(page);
 await expect(edge).toHaveAttribute('aria-valuenow','360');
 expect(await page.evaluate(()=>[...(window as unknown as {__widths:Set<number>}).__widths])).toEqual([360]);
 await edge.focus(); await page.keyboard.press('ArrowLeft');
 await expect(edge).toHaveAttribute('aria-valuenow','352');
 await edge.dblclick();
 await expect(edge).toHaveAttribute('aria-valuenow','300');
 await page.reload();
 await listed(page);
 expect(await width(page,'#sidebar')).toBe(300);
});

test('the edges of the Agent\'s details and of Lead\'s dock drag them over the page in the dock, and a reload draws the widths kept with no jump (#5146)',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chat);
 await listed(page);
 const drag=async(name:string,by:number)=>{ const box=(await page.getByRole('separator',{name}).boundingBox())!; const x=box.x+4; await page.mouse.move(x,400); await page.mouse.down(); await page.mouse.move(x+by-150,400,{steps:4}); await page.mouse.move(x+by+200,400,{steps:4}); await page.mouse.move(x+by,400,{steps:4}); await page.mouse.up(); };
 const own=await width(page,'#details');
 await drag('Agent details width',-100);
 await expect(page.getByRole('separator',{name:'Agent details width'})).toHaveAttribute('aria-valuenow',String(own+100));
 const before=(await page.locator('.shell').boundingBox())!;
 await page.keyboard.press('Control+j');
 await expect(page.frameLocator('.dock-frame').locator('.composer__input')).toBeVisible({timeout:30000});
 // Back over the dock's own chat, which would take the pointer.
 await drag('Dock width',-180);
 await expect(page.getByRole('separator',{name:'Dock width'})).toHaveAttribute('aria-valuenow','540');
 expect(await page.locator('.shell').boundingBox()).toEqual(before);
 await page.addInitScript(()=>{ const seen:Record<string,number[]>={}; Object.assign(window,{__widths:seen}); const look=()=>{ for(const id of ['details','lead-dock']) { const wide=document.getElementById(id)?.offsetWidth; if(wide&&!seen[id]?.includes(wide)) (seen[id]??=[]).push(wide); } requestAnimationFrame(look); }; look(); });
 await page.reload(); await listed(page);
 await page.keyboard.press('Control+j');
 await expect(page.getByRole('separator',{name:'Dock width'})).toHaveAttribute('aria-valuenow','540');
 expect(await page.evaluate(()=>(window as unknown as {__widths:unknown}).__widths)).toEqual({details:[own+100],'lead-dock':[540]});
 await page.getByRole('separator',{name:'Dock width'}).dblclick();
 await expect.poll(()=>width(page,'#lead-dock')).toBe(360);
 await page.keyboard.press('Control+j');
 await page.getByRole('separator',{name:'Agent details width'}).dblclick();
 await expect.poll(()=>width(page,'#details')).toBe(own);
});

test.describe('on a phone',()=>{
 test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 test('the menu opens on the Conversations: faces that swipe, Leave a note beside Settings, and two rows whole, three on a tall one',async({page})=>{
  test.setTimeout(120000);
  await signIn(page,'omar@example.com',chat);
  for(const [size,rows] of [[{width:390,height:664},2],[{width:375,height:667},2],[{width:390,height:844},3],[{width:360,height:740},2],[{width:320,height:640},1]] as const) {
   await page.setViewportSize(size); await page.reload(); await listed(page);
   expect((await sidebar(page).boundingBox())!.width,`the drawer at ${size.width}`).toBeCloseTo(Math.min(344,size.width*0.88),0);
   expect(await wholeRows(page),`whole rows at ${size.width} x ${size.height}`).toBeGreaterThanOrEqual(rows);
   expect(await page.evaluate(()=>[document.scrollingElement!.scrollWidth-innerWidth,...['#sidebar','#sidebar .sb-scroll'].map(part=>{ const node=document.querySelector(part)!; return node.scrollWidth-node.clientWidth; })]),`no sideways overflow at ${size.width}`).toEqual([0,0,0]);
  }
  await page.setViewportSize({width:390,height:844}); await page.reload(); await listed(page);
  const note=sidebar(page).getByRole('button',{name:'Leave a note'}), gear=sidebar(page).getByRole('link',{name:'Settings',exact:true});
  const [a,b]=[(await note.boundingBox())!,(await gear.boundingBox())!];
  expect([a.width,a.height,b.width,b.height,a.y]).toEqual([44,44,44,44,b.y]);
  expect(b.x-(a.x+a.width)).toBeLessThanOrEqual(8);
  // One line of faces, the name under each, which a finger swipes.
  const faces=sidebar(page).locator('#sb-agents'), last=faces.locator('.agent-tile').last();
  expect(new Set(await faces.locator('.agent-tile').evaluateAll(tiles=>tiles.map(tile=>tile.getBoundingClientRect().top))).size).toBe(1);
  await expect(last).not.toBeInViewport({ratio:1});
  await faces.evaluate(row=>{ row.scrollLeft=row.scrollWidth; });
  await expect(last).toBeInViewport({ratio:1});
  await expect(sidebar(page).getByText('Critic',{exact:true}).first()).toBeVisible();
  // The fold gives the names, each with its pen, and is kept for the person.
  const fold=sidebar(page).getByRole('button',{name:'Agent names'});
  await expect(fold).toHaveAttribute('aria-expanded','false');
  const saved=page.waitForResponse(answer=>answer.url().endsWith('/api/sidebar/view')&&answer.request().method()==='PUT');
  await fold.click();
  expect((await saved).status()).toBe(200);
  await expect(sidebar(page).locator('.agent-cell__pen')).toHaveCount(5);
  await page.reload(); await listed(page);
  await expect(fold).toHaveAttribute('aria-expanded','true');
  await expect(sidebar(page).getByRole('link',{name:'New private conversation with Critic'})).toBeVisible();
  // A computer still opens on the names it always had, and the phone goes back to its faces.
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded','false');
 });
});

for(const count of [5,18]) for(const size of [{width:390,height:844},{width:900,height:800},{width:1366,height:768},{width:1440,height:900},{width:1920,height:1080}])
 test(`the panel's walk with ${count} Agents at ${size.width}`,async({page})=>{
  test.setTimeout(120000);
  await (count===18?add(rest):laneRunAsync(`delete from public.hermes_agents where id in (${rest.map(({id})=>`'${id}'`).join(',')})`));
  await laneRunAsync(`delete from public.sidebar_views where person_id='${omar}'`);
  await page.setViewportSize(size);
  await signIn(page,'omar@example.com',chat);
  const errors=consoleErrors(page); const found:Fault[]=[];
  const walk=async(state:string)=>{ for(const fault of faultsIn(await measureScrolled(page,{sideways:true,parts:'#sidebar',only:'#sidebar'}))) found.push({state,fault}); };
  await listed(page);
  const fold=sidebar(page).getByRole('button',{name:'Agent names'});
  const dir='test-results/screenshots/sidebar-room'; await mkdir(dir,{recursive:true});
  for(const state of size.width<768?['faces','names']:['names','faces']) {
   await expect(fold).toHaveAttribute('aria-expanded',String(state==='names'));
   if(state==='names') await expect(sidebar(page).getByRole('button',{name:'12 more',exact:true})).toHaveCount(count===18?1:0);
   await walk(state);
   await page.screenshot({path:`${dir}/${count}-${size.width}-${state}.png`});
   if(state==='names'&&count===18) { await sidebar(page).getByRole('button',{name:'12 more',exact:true}).click(); await expect(sidebar(page).locator('.agent-cell')).toHaveCount(18); await walk('every name'); }
   await fold.click();
  }
  expectNoFaults(found,`${count} Agents at ${size.width}`);
  expect(errors).toEqual([]);
 });
