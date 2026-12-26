import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync as query, laneRowsAsync, type Page } from './fresh-seed';
import type { Browser, Locator } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { settled } from './settled';
import { signIn } from './sign-in';
import { leaks, snapshot } from './role-check';

// #3701: the role check of the layout design (design-reference-layout/NOTES.md, Round 10 §C9 and §E) over the shell.
// Each of the four roles, at 1440 × 900 and at 390 × 844 with touch, presses every visible control of the shell (the rail
// or the tab bar, the top bar, the page's head, the side panel or the drawer, and each item of each menu they open),
// presses them with the other mouse button, drags the panel's first row onto the page (on a phone, a finger drags the
// drawer's first row and swipes along the tab bar), types into the search box and
// picks what it found, presses the shell's keys (⌘K, ⌘J, Escape, N), types in Lead's dock and sends (a Viewer is offered
// no box there), and a Viewer asks the Team chat's address directly
// to send. The bell and Inbox (#3706) are pressed through, and another person's notification asked for directly; no
// notification of another person's changes. The whole public schema is read before and after (tests/role-check.ts): a Viewer changes no shared row, and
// nobody changes another person's row. A Contributor and a Viewer also press every control of each of the main Agent's
// nine tabs (#3707) and ask to rename it directly, which is refused; and every control of the Memory, Routines, Tools and
// Learning tabs of an Agent on its own profile, whose memory, curator, Routines' run options and blueprints, approval policy
// and the sites it never opens they ask to change directly, as they ask to change every Agent's web search, and the
// Settings tab of that Agent, whose personality they ask to change directly, as they ask to change every Agent's video
// backend and Mixture of Agents (#3707, the Models slice), which is refused too, the fake Engine
// asked to change nothing. The first test plants both kinds of leak and proves
// the oracle names each.
const company='10000000-0000-0000-0000-000000000001', slug='rs-learning', profile=`co-${company.replaceAll('-','')}`;
// The main Agent: this spec's own, unless the lane already has one (the layout walk's).
let lead='a3701000-0000-4000-8000-000000000002';
const board='b3706000-0000-4000-8000-000000000001', list='b3706000-0000-4000-8000-000000000002', card='b3706000-0000-4000-8000-000000000003';
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',
 reviewer:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004'};
const roles=[['Administrator','omar'],['Manager','manager'],['Contributor','reviewer'],['Viewer','viewer']] as const;
// An Agent on its own profile (#3707 slice 2): the main Agent shares the Company's, which refuses every change of its
// memory and curator to anyone, so the Role's own refusal is proved on this one, whose Memory and Learning tabs draw them.
const scout='a3707000-0000-4000-8000-000000000003', scoutProfile=`ag-${scout.replaceAll('-','')}`;
const sizes=[{width:1440,height:900},{width:390,height:844}];
const planBoard='70000000-0000-4000-8000-000000003712', checkedCard='72000000-0000-4000-8000-000000003712';
// Another person's Conversation, which a writer may not act on (#3707 closing slice): the chat options live on its session alone.
const guardChat='37070000-0000-4000-8000-000000000001';

let fake:Awaited<ReturnType<typeof laneHermes>>;
// Each test is independent: an oracle test plants its own row and puts it back, and a role check compares only the rows
// before and after its own person works. So the tests spread over a shard's lanes instead of holding one worker for the
// whole serial group (#3929); each lane's beforeAll seeds its own stack and starts its fake Engine.
test.describe.configure({mode:'parallel'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
  select '${lead}','${company}',gen_random_uuid(),'Lead',true,'${profile}'
  where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default);
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
  on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false`);
 // The Plan board the board's check works (#3702): Omar its Admin, Company editing on, so a Contributor or above changes it
 // and a Company Viewer reads it; two lists, three cards and a green label for the number keys.
 await query(`insert into plan_board.boards(id,company_id,name,made_by,company_editing) values('${planBoard}','${company}','Checked board','${people.omar}',true) on conflict do nothing;
  insert into plan_board.members(company_id,board_id,person_id,role,added_by) values('${company}','${planBoard}','${people.omar}','admin','${people.omar}') on conflict do nothing;
  insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values
   ('71000000-0000-4000-8000-000000003712','${company}','${planBoard}','Ideas',2^47,'${people.omar}'),
   ('71000000-0000-4000-8000-000000003713','${company}','${planBoard}','Doing',2^47+16384,'${people.omar}') on conflict do nothing;
  insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by) values
   ('72000000-0000-4000-8000-000000003712','${company}','${planBoard}','71000000-0000-4000-8000-000000003712','Brief the next reel',2^47,'${people.omar}'),
   ('72000000-0000-4000-8000-000000003713','${company}','${planBoard}','71000000-0000-4000-8000-000000003712','Design the carousel',2^47+16384,'${people.omar}'),
   ('72000000-0000-4000-8000-000000003714','${company}','${planBoard}','71000000-0000-4000-8000-000000003713','Schedule the post',2^47,'${people.omar}') on conflict do nothing;
  insert into plan_board.labels(company_id,board_id,name,colour,created_by) select '${company}','${planBoard}','Video','green','${people.omar}'
   where not exists(select 1 from plan_board.labels where board_id='${planBoard}')`);
 // The card the card's check opens (#3703): a due date, a description, a checklist and a text field of the board's own.
 await query(`update plan_board.boards set custom_fields=true where id='${planBoard}';
  update plan_board.cards set due_at=now()+interval '2 days',description='The brief, in one line.' where id='${checkedCard}';
  insert into plan_board.custom_fields(id,company_id,board_id,name,kind,position,on_front,created_by) values('77000000-0000-4000-8000-000000003712','${company}','${planBoard}','Budget','text',1,false,'${people.omar}') on conflict do nothing;
  insert into plan_board.checklists(id,company_id,board_id,card_id,name,position,created_by) values('74000000-0000-4000-8000-000000003712','${company}','${planBoard}','${checkedCard}','Shots',1,'${people.omar}') on conflict do nothing;
  insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,created_by) select '${company}','${planBoard}','74000000-0000-4000-8000-000000003712','The opening shot',1,'${people.omar}'
   where not exists(select 1 from plan_board.checklist_items where checklist_id='74000000-0000-4000-8000-000000003712')`);
 lead=(await laneRowsAsync<{id:string}>(`select id from public.hermes_agents where company_id='${company}' and is_default`))[0].id;
 fake.settings.profiles.set(scoutProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Scout'});
 fake.settings.memoryKeysSet.add('retaindb');
 fake.settings.cron.set(scoutProfile,[{id:'3707b0000001',name:'Weekly report',prompt:'Weekly report',skills:[],skill:null,model:null,provider:null,schedule:{kind:'cron',expr:'0 9 * * 1',display:'0 9 * * 1'},schedule_display:'0 9 * * 1',
  repeat:{times:4,completed:1},enabled:true,state:'scheduled',paused_at:null,paused_reason:null,created_at:'2026-11-20T08:00:00Z',next_run_at:null,last_run_at:null,last_status:null,last_error:null,deliver:'local',origin:null,timezone:'UTC',reasoning_effort:'high'}]);
 await query(`insert into public.agent_profiles(agent_id,company_id) values ('${scout}','${company}') on conflict do nothing;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${scout}','${company}',gen_random_uuid(),'Scout',false,'${scoutProfile}') on conflict do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',person,'${scout}'
   from unnest(array['${people.manager}','${people.reviewer}','${people.viewer}']::uuid[]) person on conflict do nothing;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${guardChat}','${company}','${people.omar}','${lead}','Lead',null) on conflict do nothing`);
 // #3706: a Plan board card with one unread notification for each of the four people, which the top bar's bell and
 // Inbox show and clear; each role may clear only its own.
 await query(`insert into plan_board.boards(id,company_id,name,made_by) values ('${board}','${company}','Role check board','${people.omar}') on conflict do nothing;
  insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values ('${list}','${company}','${board}','To do',1,'${people.omar}') on conflict do nothing;
  insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by,number) values ('${card}','${company}','${board}','${list}','Role check card',1,'${people.omar}',1) on conflict do nothing;
  delete from plan_board.notifications where card_id='${card}';
  insert into plan_board.notifications(company_id,person_id,board_id,card_id,actor_id,kind,about)
  select '${company}',person,'${board}','${card}','${people.omar}','mentioned','{}' from unnest(array['${Object.values(people).join("','")}']::uuid[]) as person`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function opened(browser:Browser,who:keyof typeof people,size:{width:number,height:number}) {
 const context=await browser.newContext({viewport:size,hasTouch:size.width<768});
 const page=await context.newPage();
 // A press that opens a new tab (Help) opens it in this context: it is closed as it comes.
 context.on('page',other=>{ if(other!==page) void other.close(); });
 await signIn(page,`${who}@example.com`,`/c/${slug}/chats`);
 return {page,close:()=>context.close()};
}
// The app opens Chats on the main Agent's Team chat: where it landed is the page each press starts from. The Team chat's own
// head takes the frame head's place at both sizes (app/conversation/head.css, #3796, #3797), so the page is drawn once that
// head shows; the frame head is only in the page, hidden (#3827).
let landed='';
async function chats(page:Page) { await page.goto(`/c/${slug}/chats`); await expect(page.locator('.frame-head').first()).toBeAttached(); await expect(page.locator('.team-chat .chat__top')).toBeVisible(); landed=new URL(page.url()).pathname; }

// The shell's own controls on the page shown, named so each is found again on a fresh page: where it is, its name, its address.
const shellRoots=(narrow:boolean)=>narrow?['.shell-tabbar','.frame-head','#sidebar']:['.shell-rail','.shell-top','.frame-head','#sidebar'];
type Control={root:string,name:string,href:string|null,index:number};
const controls='a[href],button,[role="menuitem"],[role="button"],[role="tab"],summary';
async function controlsIn(page:Page,root:string):Promise<Control[]> {
 return page.locator(root).first().evaluate((node,{root,controls})=>{
  const seen=new Map<string,number>();
  return [...node.querySelectorAll(controls)]
   .filter(control=>control.checkVisibility()&&!(control as HTMLButtonElement).disabled&&control.getAttribute('aria-disabled')!=='true'
    // A link to another site or tab (Help) is no write of this app's.
    &&control.getAttribute('target')!=='_blank')
   .map(control=>{ const name=(control.getAttribute('aria-label')||control.textContent||'').replace(/\s+/g,' ').trim(); const href=control.getAttribute('href');
    const key=`${name}|${href}`; const index=seen.get(key)??0; seen.set(key,index+1); return {root,name,href,index}; });
 },{root,controls});
}

// Presses one control, found again by its name and address on the page as it is now; true when it was there to press.
async function press(page:Page,control:Control,how:'click'|'right'|'tap'='click') {
 const marked=await page.evaluate(({control,controls})=>{
  document.querySelector('[data-role-check]')?.removeAttribute('data-role-check');
  const root=document.querySelector(control.root); if(!root) return false;
  const same=[...root.querySelectorAll(controls)].filter(node=>node.checkVisibility()&&(node.getAttribute('aria-label')||node.textContent||'').replace(/\s+/g,' ').trim()===control.name&&node.getAttribute('href')===control.href);
  const node=same[control.index]; if(!node) return false;
  node.setAttribute('data-role-check',''); return true;
 },{control,controls});
 if(!marked) return false;
 const target=page.locator('[data-role-check]');
 try {
  if(how==='tap') await target.tap({timeout:3000});
  else await target.click({timeout:3000,button:how==='right'?'right':'left'});
  return true;
 } catch { return false; }
}

// A finger dragged from one point to another, as a touch screen sends it (Playwright's touchscreen only taps).
async function touchDrag(page:Page,from:{x:number,y:number},to:{x:number,y:number}) {
 const cdp=await page.context().newCDPSession(page);
 const at=(step:number)=>[{x:Math.round(from.x+(to.x-from.x)*step/8),y:Math.round(from.y+(to.y-from.y)*step/8)}];
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:at(0)});
 for(let step=1;step<=8;step++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:at(step)});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await cdp.detach();
}

// The Plan board notifications (#3706), which are not in the public schema: each person's, read or not. A person's press
// changes only their own; one that reads or clears another's is a leak.
async function notes() {
 const rows=(await query(`select person_id||' '||id||' '||(read_at is null) from plan_board.notifications where company_id='${company}' order by id`)).trim();
 return rows?rows.split('\n'):[];
}
function noteLeaks(before:string[],after:string[],person:string) {
 const was=new Map(before.map(row=>{ const [who,id,unread]=row.split(' '); return [id,{who,unread}]; }));
 return after.flatMap(row=>{ const [who,id,unread]=row.split(' '); const then=was.get(id);
  return then&&who!==person&&then.unread!==unread?[`plan_board.notifications: another person's notification ${unread==='true'?'marked unread':'marked read'} (id ${id})`]:[]; });
}

// The bell and Inbox (#3706): every press of the bell's panel and of Inbox's head, and a direct ask to mark every
// notification of the person's read and another person's one; the number of presses made.
async function clearNotes(page:Page,narrow:boolean,person:string) {
 let pressed=0;
 if(!narrow){
  await chats(page);
  const bell=page.locator('.shell-top').getByRole('button',{name:/^Notifications/});
  // Drawn a moment after the page (its first count waits 1.5s), and the panel's rows once its read answers.
  await expect(bell).toBeVisible({timeout:10000});
  await bell.click();
  const panel=page.getByRole('dialog',{name:'Notifications'});
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute('aria-busy','true',{timeout:10000});
  for(const name of [/^Mark card read/,/^Mark read$/,/^Mark all as read$/]){
   const each=panel.getByRole('button',{name});
   for(let at=await each.count();at>0;at--) if(await each.first().click({timeout:3000}).then(()=>true,()=>false)) pressed++;
  }
 }
 for(const view of ['','?view=mentions','?view=updates']){
  await page.goto(`/c/${slug}/approvals${view}`);
  const mark=page.locator('.frame-head').getByRole('button',{name:'Mark all as read'});
  if(await mark.count()&&await mark.click({timeout:3000}).then(()=>true,()=>false)) pressed++;
 }
 const origin=new URL(page.url()).origin, api=`/c/${slug}/plan/addon/api`;
 await page.request.post(`${api}/notifications/read`,{headers:{origin},data:{card}}); pressed++;
 const others=(await query(`select id from plan_board.notifications where card_id='${card}' and person_id<>'${person}' order by id limit 1`)).trim();
 if(others){ const answer=await page.request.put(`${api}/notifications/${others}`,{headers:{origin},data:{read:true}}); expect(answer.ok(),'another person\'s notification is refused').toBe(false); pressed++; }
 return pressed;
}

// The main Agent's page (#3707), each of its nine tabs: every visible control on it pressed, from the tab's own address
// each time, by a role that may not change the Agent (a Contributor or a Viewer), and the same change asked for directly.
const agentTabs=['','/tasks','/files','/memory','/routines','/tools','/learning','/log','/settings'];
// The Engine's own record of an Agent's memory, learning and settings is not in the database, so the fake Engine is the
// oracle there (#3707 slice 2): a role that may not change the Agent asks it to change none of them.
const engineWrites=()=>fake.settings.managementRequests.filter(request=>request.method!=='GET'&&/^\/api\/(curator|memory|config|skills|learning|cron|tools|model|webhooks|ops|actions|plugins\/gtmworks\/quick-commands)/.test(request.path??'')).map(request=>`${request.method} ${request.path}`);
async function agentPage(page:Page,narrow:boolean) {
 let pressed=0;
 const engineBefore=engineWrites().length;
 for(const address of [...agentTabs.map(tab=>`/c/${slug}/agents/${lead}${tab}`),`/c/${slug}/agents/${scout}/memory`,`/c/${slug}/agents/${scout}/routines`,`/c/${slug}/agents/${scout}/tools`,`/c/${slug}/agents/${scout}/learning`,`/c/${slug}/agents/${scout}/settings`]){
  const ready=async()=>{
   if(new URL(page.url()).pathname!==address||await page.locator('dialog[open], [role="dialog"]').count()) { await page.goto(address); await expect(page.locator('#agp')).toBeVisible(); }
   await page.keyboard.press('Escape');
  };
  await ready();
  for(const control of await controlsIn(page,'.ag-page')){
   await ready();
   if(await press(page,control,narrow?'tap':'click')) pressed++;
  }
 }
 const asked=await page.request.post('/api/agent-page',{headers:{origin:new URL(page.url()).origin},data:{company,agent:lead,changes:{name:'Role check renamed'}}});
 expect(asked.ok(),'the Agent\'s name is refused to a role that may not change it').toBe(false);
 // How its memory works, its long-term memory and its curator, asked for directly.
 for(const [path,data] of [['/api/agent-settings',{company,agent:scout,setting:'memory.memory_enabled',value:false}],['/api/agent-memory-settings',{company,agent:scout,provider:'retaindb'}],
  ['/api/agent-learning',{company,agent:scout,action:'pause'}],['/api/agent-learning',{company,agent:scout,action:'run'}],
  // How a Routine runs and a Routine from a blueprint (#3707, the Routines slice).
  ['/api/agent-routines',{company,agent:scout,action:'options',routine:'3707b0000001',options:{repeat:null}}],['/api/agent-routines',{company,agent:scout,action:'blueprint',blueprint:'custom-reminder',values:{},timezone:'UTC'}],
  // Before a risky step, the sites it never opens, and every Agent's web search (#3707, the Tools and safety slice).
  ['/api/agent-settings',{company,agent:scout,setting:'approvals.mode',value:'off'}],['/api/agent-settings',{company,agent:scout,settings:{'security.website_blocklist.domains':['example.com'],'security.website_blocklist.enabled':true}}],
  ['/api/web-search',{company,value:'exa'}],
  // Its personality, and every Agent's video backend and Mixture of Agents (#3707, the Models slice).
  ['/api/agent-settings',{company,agent:scout,setting:'display.personality',value:'concise'}],['/api/video-provider',{company,value:'FAL'}],
  ['/api/moa',{company,value:'openai-codex/gpt-5.5 → openai-codex/gpt-5.5-mini'}]] as const) {
  const answer=await page.request.post(path,{headers:{origin:new URL(page.url()).origin},data});
  expect(answer.ok(),`${path} ${JSON.stringify(data)} is refused to a role that may not change the Agent`).toBe(false);
 }
 expect(engineWrites().slice(engineBefore),'the Engine was asked to change nothing of the Agent').toEqual([]);
 return pressed+13;
}

// The closing slice's guarded surfaces (#3707): a Manager, a Contributor and a Viewer are refused the Engine's operations,
// an Agent's webhooks and quick commands, and another person's chat options directly, and the fake Engine is asked to change nothing.
async function surfaceRefusals(page:Page) {
 const origin=new URL(page.url()).origin;
 const before=engineWrites().length;
 const read=await page.request.get(`/api/engine-ops?company=${company}&what=logs`,{headers:{origin}});
 expect(read.status(),'the Engine operations read is refused').toBe(403);
 for(const [path,data] of [
  ['/api/engine-ops',{company,action:'doctor'}],
  ['/api/agent-webhooks',{company,agent:lead,action:'create',name:'role-check',events:[],prompt:'x'}],
  ['/api/agent-quick-commands',{company,agent:lead,action:'create',name:'rc',target:'/goal x'}],
  ['/api/conversation-options',{company,conversation:guardChat,key:'fast',value:true}],
 ] as const) {
  const answer=await page.request.post(path,{headers:{origin},data});
  expect(answer.ok(),`${path} is refused to a role that may not change it`).toBe(false);
 }
 expect(engineWrites().slice(before),'the Engine was asked to change nothing of the closing slice').toEqual([]);
 return 5;
}

// Everything a person does to the shell, as one role at one size; the number of presses made.
async function work(page:Page,narrow:boolean,viewer:boolean) {
 let pressed=0;
 const ready=async(root:string)=>{
  if(new URL(page.url()).pathname!==landed||await page.locator('dialog[open], [role="dialog"]').count()) await chats(page);
  await page.keyboard.press('Escape');
  // A press's page can land after the drawer opened, and a new page closes it, or a late dialog (Settings) covers the
  // menu button: Chats is opened again, and the drawer, until it stays.
  if(narrow&&root==='#sidebar') await expect(async()=>{
   if(await page.locator('dialog[open], [role="dialog"]').count()) await chats(page);
   if(!await page.locator('.sidebar.is-open').count()) await page.locator('.mobile-menu').click({timeout:2000});
   await expect(page.locator('.sidebar.is-open')).toBeVisible({timeout:2000});
  }).toPass({timeout:15000});
 };
 await chats(page);
 for(const root of shellRoots(narrow)){
  await ready(root);
  for(const control of await controlsIn(page,root)){
   await ready(root);
   if(!await press(page,control,narrow?'tap':'click')) continue;
   pressed++;
   // A press that opened a menu: each of its items, opened again before each.
   const menu=page.locator('[role="menu"]').filter({visible:true});
   if(await menu.count()){
    const items=await menu.first().evaluate(node=>[...node.querySelectorAll('[role="menuitem"],a[href],button')].filter(item=>item.checkVisibility()&&item.getAttribute('target')!=='_blank')
     .map(item=>({name:(item.getAttribute('aria-label')||item.textContent||'').replace(/\s+/g,' ').trim(),href:item.getAttribute('href')})));
    for(const item of items){
     // Signing out ends the walk's own session: it is no write, and the check signs in once per run.
     if(/sign out|log out/i.test(item.name)) continue;
     await ready(root);
     if(!await press(page,control)) continue;
     const found=page.locator('[role="menu"]').filter({visible:true}).first().locator('[role="menuitem"],a[href],button').filter({hasText:item.name}).first();
     if(await found.count()&&await found.click({timeout:3000}).then(()=>true,()=>false)) pressed++;
    }
   }
  }
 }
 // The other mouse button on each place of the rail, and the panel's first row dragged onto the page.
 if(!narrow){
  await ready('.shell-rail');
  for(const control of await controlsIn(page,'.shell-rail')) if(await press(page,control,'right')) { pressed++; await page.keyboard.press('Escape'); }
  await ready('#sidebar');
  const row=page.locator('#sidebar a[href]').filter({visible:true}).first();
  if(await row.count()){ await row.dragTo(page.locator('.app-content').first()).catch(()=>{}); pressed++; }
 } else {
  // A finger drags the drawer's first row down onto the page, and swipes along the tab bar.
  // Each is measured with the drawer open and a short wait, opened again until it holds: a page that lands late closes the
  // drawer after `ready`, and an unbounded wait for its row then hung a repeat for the test's ten minutes (#3738's CI).
  const measured=async(root:string,selector:string)=>{
   const boxes:{x:number,y:number,width:number,height:number}[]=[];
   await expect(async()=>{
    await ready(root);
    const box=await page.locator(selector).filter({visible:true}).first().boundingBox({timeout:2000});
    expect(box,`${selector} drawn`).not.toBeNull();
    if(box) boxes[0]=box;
   }).toPass({timeout:30000});
   return boxes[0];
  };
  const row=await measured('#sidebar','#sidebar a[href]');
  await touchDrag(page,{x:row.x+row.width/2,y:row.y+row.height/2},{x:row.x+row.width/2+120,y:row.y+row.height/2+320}); pressed++;
  const bar=await measured('.shell-tabbar','.shell-tabbar');
  await touchDrag(page,{x:bar.x+40,y:bar.y+bar.height/2},{x:bar.x+bar.width-40,y:bar.y+bar.height/2}); pressed++;
 }
 // The search box: typed into, moved through and picked from.
 await chats(page);
 await page.keyboard.press('ControlOrMeta+k');
 const box=page.getByRole('dialog').getByRole('combobox');
 await box.pressSequentially('a',{delay:20}); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); pressed++;
 // The shell's keys.
 await chats(page);
 for(const key of ['ControlOrMeta+j','ControlOrMeta+j','ControlOrMeta+k','Escape','n','Escape']) { await page.keyboard.press(key); pressed++; }
 // Lead's dock, typed into: a writer writes in their private chat with Lead and sends; a Viewer, whose dock opens on the
 // Team chat to read, is offered no box to type in.
 await chats(page);
 await page.keyboard.press('ControlOrMeta+j');
 const dock=page.frameLocator('.dock-frame');
 await expect(dock.locator('.chat').first()).toBeVisible({timeout:30000});
 const message=dock.getByRole('textbox',{name:'Message'});
 if(viewer) await expect(message,'a Viewer is offered no box to type in the dock').toHaveCount(0);
 else { await message.pressSequentially('Role check: typed in the dock',{delay:10}); await message.press('Enter'); }
 pressed++;
 await page.getByRole('button',{name:'Close Lead',exact:true}).click();
 // A Viewer's direct ask to send in the Team chat, which the shell never offers them.
 if(viewer){
  const answer=await page.request.post('/api/team-chat',{headers:{origin:new URL(page.url()).origin},data:{company,agent:lead,sendKey:randomUUID(),message:'Role check: a Viewer sends'}});
  expect(answer.ok(),'a Viewer is refused sending in the Team chat').toBe(false);
  pressed++;
 }
 return pressed;
}

test('the oracle names another person\'s notification cleared',async()=>{
 await query(`update plan_board.notifications set read_at=null where card_id='${card}' and person_id='${people.omar}'`);
 const before=await notes();
 expect(before.length,'the seeded notifications').toBeGreaterThanOrEqual(4);
 await query(`update plan_board.notifications set read_at=now() where card_id='${card}' and person_id='${people.omar}'`);
 const found=noteLeaks(before,await notes(),people.viewer);
 await query(`update plan_board.notifications set read_at=null where card_id='${card}' and person_id='${people.omar}'`);
 expect(found.some(line=>line.startsWith('plan_board.notifications: another person\'s notification marked read')),found.join('\n')).toBe(true);
 expect(noteLeaks(before,before,people.omar)).toEqual([]);
});

test('the oracle names a change to the Engine\'s webhooks, quick commands and operations a role made',async()=>{
 const before=engineWrites().length;
 fake.settings.managementRequests.push(
  {method:'POST',path:'/api/webhooks',body:{}},
  {method:'PUT',path:'/api/plugins/gtmworks/quick-commands',body:{}},
  {method:'POST',path:'/api/ops/doctor',body:{}},
 );
 try {
  expect(engineWrites().slice(before)).toEqual(['POST /api/webhooks','PUT /api/plugins/gtmworks/quick-commands','POST /api/ops/doctor']);
 } finally { fake.settings.managementRequests.splice(before); }
});

test('the oracle names a shared row a Viewer changed and another person\'s row',async()=>{
 await query(`update public.companies set name=replace(name,' planted','') where id='${company}'; update public.people set bio=null where id='${people.omar}'`);
 const before=await snapshot();
 // The two leaks a press could make, put in by hand: a shared row (the Company's name) and Omar's own row.
 await query(`update public.companies set name=name||' planted' where id='${company}'; update public.people set bio='Planted' where id='${people.omar}'`);
 const found=leaks(before,await snapshot(),{person:people.viewer,viewer:true});
 await query(`update public.companies set name=replace(name,' planted','') where id='${company}'; update public.people set bio=null where id='${people.omar}'`);
 expect(found.some(line=>line.startsWith('companies: a shared row written by a Viewer')),found.join('\n')).toBe(true);
 expect(found.some(line=>line.startsWith(`people: another person's row written (id ${people.omar})`)),found.join('\n')).toBe(true);
 // A writer may change a shared row, never another person's.
 const writer=leaks(before,before,{person:people.manager,viewer:false});
 expect(writer).toEqual([]);
});

for(const [role,who] of roles) for(const size of sizes){
 test(`the role check, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(600000);
  const {page,close}=await opened(browser,who,size);
  const before=await snapshot(), notesBefore=await notes();
  const pressed=await work(page,size.width<768,who==='viewer')+await clearNotes(page,size.width<768,people[who])+(who==='viewer'||who==='reviewer'?await agentPage(page,size.width<768):0)+(who==='omar'?0:await surfaceRefusals(page));
  const after=await snapshot();
  expect(pressed,'the presses made').toBeGreaterThan(20);
  expect(leaks(before,after,{person:people[who],viewer:who==='viewer'}),`${role} at ${size.width}, ${pressed} presses`).toEqual([]);
  expect(noteLeaks(notesBefore,await notes(),people[who]),`${role} at ${size.width}: the bell and Inbox`).toEqual([]);
  await close();
 });
}

// #3702: the Plan board's board in the Work page, worked by each role at both sizes: every visible control of its head
// pressed (a finger's tap on a phone), each card's other mouse button, a card's keys under the pointer (`@` and a
// comment typed, the first label's 1, watch's S, Space to join it), and a card dragged to the next list. The public
// schema and the Plan board's own are read before and after: a Viewer changes no shared row, and nobody another's.
// What the head's menus offer (the board's visibility, closing it) is opened and left: a change there is the Admin's
// alone, and it would change the board the next role checks.
async function boardWork(page:Page,narrow:boolean) {
 let pressed=0;
 const address=`/c/${slug}/plan/b/${planBoard}`;
 const inner=page.frameLocator('iframe[name="gw-plan"]');
 // Each press starts from a fresh board page, as the shell's do from a fresh Chats page.
 const ready=async()=>{
  await page.goto(address);
  await expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false');
 };
 await ready();
 const names=await inner.locator('.board-head').evaluate((head,controls)=>[...head.querySelectorAll(controls)]
  .filter(control=>control.checkVisibility()&&!(control as HTMLButtonElement).disabled&&control.getAttribute('target')!=='_blank')
  .map(control=>control.id?`#${control.id}`:''),controls);
 const count=await inner.locator('.board-head').locator(controls).count();
 for(let index=0;index<count;index++){
  await ready();
  const control=names[index]?inner.locator(names[index]!):inner.locator('.board-head').locator(controls).nth(index);
  if(!await control.isVisible().catch(()=>false)) continue;
  // A link of the head (the Work tabs, in the head at both sizes since #3798) opens its page in the top window, and a tap
  // returns before that page has come. It is waited for: a page that listens for its own end, as this one does while something
  // is unsaved (#4301), has Chromium drop a second navigation asked for meanwhile with no answer, and it hung for ever (#4284).
  // It is the page that is waited for, not the link's own address: the Plan tab's, /work, is sent on to a board (#4547).
  // It is known by its tag, never by `instanceof`: the page around the frame watches the board, and a link it reached before the
  // board's own scripts is of that page's window, no HTMLAnchorElement of the frame's, so its page was not waited for (#5261).
  const opens=await control.evaluate(node=>node.matches('a[target="_top"]')?(node as HTMLAnchorElement).href:null);
  const came=opens?page.waitForEvent('domcontentloaded',{timeout:30000}).then(()=>true,()=>false):null;
  if(!await (narrow?control.tap({timeout:3000}):control.click({timeout:3000})).then(()=>true,()=>false)) continue;
  pressed++;
  if(came) {
   expect(await came,`the page ${opens} leads to`).toBe(true);
   // Until it is wired it still writes its own address into the history, which would cut off the navigation asked for next.
   await expect(page.locator('html')).toHaveAttribute('data-wired','true');
  }
 }
 await ready();
 // The other mouse button on each card, its menu left.
 if(!narrow) for(const card of await inner.locator('[data-card]').all()) { await card.click({button:'right',timeout:3000}).catch(()=>{}); pressed++; await page.keyboard.press('Escape'); }
 // A card's keys under the pointer.
 await ready();
 const first=inner.locator('[data-card]').first();
 if(!narrow){
  for(const key of ['1','s','Space']) { await first.hover({timeout:5000}); await page.keyboard.press(key); pressed++; await ready(); }
  await first.hover({timeout:5000}); await page.keyboard.press('@'); pressed++;
  const comment=inner.getByRole('textbox',{name:'Write a comment…'});
  if(await comment.isVisible().catch(()=>false)) { await comment.pressSequentially(' Role check',{delay:10}); await comment.press('Control+Enter'); }
  await ready();
  // A card dragged by the mouse onto the next list.
  const from=await first.boundingBox(), to=await inner.locator('[data-list]').nth(1).boundingBox();
  if(from&&to){ await page.mouse.move(from.x+30,from.y+10); await page.mouse.down(); await page.mouse.move(from.x+60,from.y+30,{steps:4}); await page.mouse.move(to.x+60,to.y+80,{steps:8}); await page.mouse.up(); pressed++; }
 } else {
  // A finger held on a card and dragged along the board.
  const from=await first.boundingBox();
  if(from){ await touchDrag(page,{x:from.x+30,y:from.y+12},{x:from.x+30,y:from.y+200}); pressed++; }
 }
 return pressed;
}
test('the oracle names a Plan board row a Viewer changed and another person\'s star',async()=>{
 await query(`update plan_board.cards set name=replace(name,' planted','') where id='72000000-0000-4000-8000-000000003714';
  delete from plan_board.board_stars where board_id='${planBoard}' and person_id='${people.omar}'`);
 const before=await snapshot('plan_board');
 await query(`update plan_board.cards set name=name||' planted' where id='72000000-0000-4000-8000-000000003714';
  insert into plan_board.board_stars(company_id,board_id,person_id) values('${company}','${planBoard}','${people.omar}') on conflict do nothing`);
 const found=leaks(before,await snapshot('plan_board'),{person:people.viewer,viewer:true,schema:'plan_board'});
 await query(`update plan_board.cards set name=replace(name,' planted','') where id='72000000-0000-4000-8000-000000003714';
  delete from plan_board.board_stars where board_id='${planBoard}' and person_id='${people.omar}'`);
 expect(found.some(line=>line.startsWith('cards: a shared row written by a Viewer')),found.join('\n')).toBe(true);
 expect(found.some(line=>line.startsWith(`board_stars: another person's row written (person_id ${people.omar})`)),found.join('\n')).toBe(true);
});

for(const [role,who] of roles) for(const size of sizes){
 test(`the Plan board's role check, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(600000);
  const {page,close}=await opened(browser,who,size);
  const before={public:await snapshot(),board:await snapshot('plan_board')};
  const pressed=await boardWork(page,size.width<768);
  const after={public:await snapshot(),board:await snapshot('plan_board')};
  expect(pressed,'the presses made').toBeGreaterThan(5);
  const viewer=who==='viewer';
  expect([...leaks(before.public,after.public,{person:people[who],viewer}),...leaks(before.board,after.board,{person:people[who],viewer,schema:'plan_board'})],
   `${role} at ${size.width}, ${pressed} presses`).toEqual([]);
  await close();
 });
}

// #3703: the card in the new look, worked by each role at both sizes: every button of the open card pressed (a finger's
// tap on a phone) and the first choice of what it opens, then the places the card saves itself typed into: its title in
// place, its description, its custom field, and a comment. What would take the card from the next role's check (delete,
// archive, move, copy, leave, closing it) is left. A Viewer's typing changes nothing: no shared row, and nobody's another's.
const leftAlone=/delete|archive|remove|leave|close|move|copy|mirror|template|share|print|export|upload|report|sign out/i;
async function cardWork(page:Page,narrow:boolean) {
 let pressed=0;
 const inner=page.frameLocator('iframe[name="gw-plan"]'), card=inner.locator('.card-window');
 const ready=async()=>{ await page.goto(`/c/${slug}/plan/c/${checkedCard}`); await expect(card.getByRole('button',{name:'Close the card'})).toBeVisible({timeout:15000}); await settled(card,'the open card'); };
 const press=async(target:Locator)=>(narrow?target.tap({timeout:3000}):target.click({timeout:3000})).then(()=>true,()=>false);
 await ready();
 // evaluateAll reads the card in the page's own task: a live change's redraw between a locator handle and its evaluate
 // left that handle detached, so every button's checkVisibility() was false and the walk pressed nothing.
 const buttons=await card.evaluateAll(boxes=>{
  const box=boxes[0]; if(!box) return [];
  return [...box.querySelectorAll('button[data-focus], input[type="checkbox"][data-focus]')]
   .filter(one=>one.checkVisibility()&&!(one as HTMLButtonElement).disabled)
   .map(one=>[one.getAttribute('data-focus')!,(one.getAttribute('aria-label')||one.textContent||'').trim()]);
 });
 for(const [focus,name] of buttons){
  if(leftAlone.test(name)||leftAlone.test(focus)) continue;
  await ready();
  if(!await press(card.locator(`[data-focus="${focus}"]`).first())) continue;
  pressed++;
  const choice=card.locator('.popover, [role="menu"]').locator('input[type="checkbox"], [role="menuitem"], .popover-body button').first();
  if(await choice.isVisible().catch(()=>false)&&!leftAlone.test((await choice.getAttribute('aria-label'))||(await choice.textContent())||'')&&await press(choice)) pressed++;
  await page.keyboard.press('Escape');
 }
 // Typed where the card saves itself.
 await ready();
 const typed=async(box:Locator,text:string,done:(box:Locator)=>Promise<unknown>)=>{
  if(!await box.isVisible().catch(()=>false)) return;
  if(await box.isDisabled()) { await box.pressSequentially(text,{timeout:2000}).catch(()=>{}); pressed++; return; }
  await box.pressSequentially(text,{delay:10}); await done(box); pressed++;
 };
 await typed(card.getByRole('textbox',{name:'Card title'}),' ·',box=>box.press('Enter'));
 await typed(card.getByRole('textbox',{name:'Budget'}),'1200',box=>box.press('Tab'));
 if(await press(card.locator('[data-focus="description-edit"]').first())) await typed(card.getByRole('textbox',{name:/description/i}).first(),' More.',()=>card.locator('[data-focus="description-save"]').first().click());
 // The comment box opens from its folded line.
 if(await press(card.getByRole('button',{name:'Write a comment…'}))) await typed(card.getByRole('textbox',{name:'Write a comment…'}),'Role check',box=>box.press('Control+Enter'));
 await ready();
 return pressed;
}
for(const [role,who] of roles) for(const size of sizes){
 test(`the card's role check, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(600000);
  const {page,close}=await opened(browser,who,size);
  const before={public:await snapshot(),board:await snapshot('plan_board')};
  const pressed=await cardWork(page,size.width<768);
  const after={public:await snapshot(),board:await snapshot('plan_board')};
  expect(pressed,'the presses made').toBeGreaterThan(3);
  const viewer=who==='viewer';
  expect([...leaks(before.public,after.public,{person:people[who],viewer}),...leaks(before.board,after.board,{person:people[who],viewer,schema:'plan_board'})],
   `${role} at ${size.width}, ${pressed} presses`).toEqual([]);
  await close();
 });
}

// #3704: the pages around the board in the new look, and the board's menu, Automation and Power-Ups, worked by each role at
// both sizes: on each of the boards home's pages every visible button of the page pressed (a finger's tap on a phone) and
// every select set to its next choice; in Automation › Reports each report's Email set to Daily (the person's own row); in
// the board menu each row opened. What would take something from the next role's check is left (leftAlone), and so is
// the head row's Create board, whose popover makes a board when it is sent. A Viewer's presses change no shared row, and
// nobody's another's. The first test plants another person's report email and proves the oracle names it.
test('the oracle names another person\'s report email written',async()=>{
 await query(`delete from plan_board.report_emails where board_id='${planBoard}' and person_id='${people.omar}'`);
 const before=await snapshot('plan_board');
 await query(`insert into plan_board.report_emails(company_id,board_id,person_id,what,every,send_to,zone) values('${company}','${planBoard}','${people.omar}','overdue','day','me','UTC') on conflict do nothing`);
 const found=leaks(before,await snapshot('plan_board'),{person:people.viewer,viewer:true,schema:'plan_board'});
 await query(`delete from plan_board.report_emails where board_id='${planBoard}' and person_id='${people.omar}'`);
 expect(found.some(line=>line.startsWith(`report_emails: another person's row written (person_id ${people.omar})`)),found.join('\n')).toBe(true);
});
async function aroundWork(page:Page,narrow:boolean,who:keyof typeof people) {
 let pressed=0;
 const inner=page.frameLocator('iframe[name="gw-plan"]');
 const press=async(target:Locator)=>(narrow?target.tap({timeout:3000}):target.click({timeout:3000})).then(()=>true,()=>false);
 const pages=['','home','templates','cards','activity','views',...who==='omar'?['export','guests']:[]];
 for(const path of pages){
  const at=`/c/${slug}/plan${path?`/${path}`:''}`;
  await page.goto(at);
  await expect(inner.locator('main').first()).toBeVisible();
  const controls=await inner.locator('main').first().evaluate(main=>[...main.querySelectorAll('button, select')]
   .filter(one=>one.checkVisibility()&&!(one as HTMLButtonElement).disabled&&one.id)
   .map(one=>[one.id,one.tagName,(one.getAttribute('aria-label')||one.textContent||'').trim()]));
  for(const [id,tag,name] of controls){
   if(leftAlone.test(name)||leftAlone.test(id)||/create|make|save|send|use|add/i.test(name)) continue;
   const control=inner.locator(`main [id="${id}"]`).first();
   if(!await control.isVisible().catch(()=>false)) continue;
   if(tag==='SELECT'){
    const next=await control.evaluate(select=>{ const box=select as HTMLSelectElement; return box.options[(box.selectedIndex+1)%box.options.length]?.value; });
    if(next!==undefined&&await control.selectOption(next,{timeout:3000}).then(()=>true,()=>false)) pressed++;
   } else if(await press(control)) pressed++;
   await page.keyboard.press('Escape');
   if(new URL(page.url()).pathname!==at) await page.goto(at);
  }
 }
 // Automation › Reports: each report's email set to Daily, the person's own choice.
 await page.goto(`/c/${slug}/plan/b/${planBoard}?automation=reports`);
 const emails=inner.getByRole('region',{name:'Reports by email'});
 await expect(emails.getByRole('combobox').first()).toBeVisible({timeout:15000});
 for(const every of await emails.getByRole('combobox',{name:/^Email /}).all()){
  if(await every.isDisabled()) { pressed++; continue; }
  await every.selectOption('day'); pressed++;
 }
 // The board menu: each row opened, then closed.
 await page.goto(`/c/${slug}/plan/b/${planBoard}`);
 await expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false');
 await press(inner.getByRole('button',{name:'Menu',exact:true}));
 const rows=await inner.locator('#board-menu').evaluate(menu=>[...menu.querySelectorAll('button[id^="menu-"]')].filter(one=>one.checkVisibility()).map(one=>[one.id,(one.textContent||'').trim()]));
 for(const [id,name] of rows){
  if(leftAlone.test(name)||leftAlone.test(id)) continue;
  if(!await inner.locator('#board-menu').isVisible()) await press(inner.getByRole('button',{name:'Menu',exact:true}));
  if(await inner.locator('#board-menu-back').isVisible().catch(()=>false)) await press(inner.locator('#board-menu-back'));
  if(await press(inner.locator(`#board-menu [id="${id}"]`))) pressed++;
 }
 return pressed;
}
for(const [role,who] of roles) for(const size of sizes){
 test(`the Plan board's pages around the board, role check, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(600000);
  const {page,close}=await opened(browser,who,size);
  const before={public:await snapshot(),board:await snapshot('plan_board')};
  const pressed=await aroundWork(page,size.width<768,who);
  const after={public:await snapshot(),board:await snapshot('plan_board')};
  expect(pressed,'the presses made').toBeGreaterThan(5);
  const viewer=who==='viewer';
  expect([...leaks(before.public,after.public,{person:people[who],viewer}),...leaks(before.board,after.board,{person:people[who],viewer,schema:'plan_board'})],
   `${role} at ${size.width}, ${pressed} presses`).toEqual([]);
  await close();
 });
}
