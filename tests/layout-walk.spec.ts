import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, expect, freshSeed, laneRunAsync as query, laneRowsAsync, type Page } from './fresh-seed';
import type { Browser } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { giveWebhook } from './fake-hermes-webhooks.mjs';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { motionEnded, settled } from './settled';
import { createServer, type Server } from 'node:http';
import { photosHostOf } from './lane.mjs';
import { consoleErrors, counts, expectNoFaults, faultsIn, measure, measureLayout, measureScrolled, plantFaults, shellParts, type Fault } from './layout-walk';
import {openedRow} from './opened-row';

// #3701: the layout walk of the layout design (design-reference-layout/NOTES.md, Round 10 §E) over the shell's own
// screens: every place the rail (on a phone the tab bar) and its More menu open, and the states the shell opens over a
// page (the search box empty and searching, Lead's dock, More, You, the Company menu, the folded panel, Settings; on a
// phone the drawer and the tab bar's More), for each of the four roles at 1440 × 900 and 390 × 844, each scrolling part
// of the shell at every screenful of its scroll. Every count (overlaps, out, ellipsis, under 44px on a phone, the page scrolling
// sideways) and the console's errors are 0. The first test plants one of each fault and proves each count goes red.
const company='10000000-0000-0000-0000-000000000001', slug='pq-learning', profile=`co-${company.replaceAll('-','')}`;
const roles=[['Administrator','omar@example.com'],['Manager','manager@example.com'],['Contributor','reviewer@example.com'],['Viewer','viewer@example.com']] as const;
const sizes=[{width:1440,height:900},{width:390,height:844}];
const planBoard='70000000-0000-4000-8000-000000003702';

let fake:Awaited<ReturnType<typeof laneHermes>>;
// The lane's photo library (tests/lane.mjs), which the card's Cover popover reads: a library with no photos.
let library:Server;
// The main Agent, whose page (#3707) is walked tab by tab.
let lead='';
// An Agent on its own profile (#3707 slice 2), since the main Agent shares the Company's: its Memory and Learning tabs draw
// how its memory works, its long-term memory, what it learned and its curator, which a shared profile shows none of.
const scout='a3707000-0000-4000-8000-000000000002', scoutProfile=`ag-${scout.replaceAll('-','')}`;
// Every Role but an Administrator sees an Agent other than the main one once given it.
const givenScout=['20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004'];
const scoutTabs=['/memory','/routines','/tools','/learning','/settings'];
const agentTabs=['','/tasks','/files','/memory','/routines','/tools','/learning','/log','/settings'];
// Each test is independent, as the role check's are: it needs only what beforeAll seeds on its lane's own stack. So the
// tests spread over the lanes and, by the line each loop is declared at, over the shards (#4182).
test.describe.configure({mode:'parallel'});
test.beforeAll(async({},testInfo)=>{
 // From the seed every time (#3771): Playwright hands a parallel file out in groups, and runs this again for each group a
 // lane takes, in the same worker. Without it the activity and the notifications below, which have no key of their own,
 // were added once more for each group.
 freshSeed(testInfo,true);
 library=createServer((request,response)=>{
  const path=new URL(request.url??'/','http://library').pathname;
  response.writeHead(200,{'content-type':'application/json'}).end(path==='/search/photos'?'{"total_pages":0,"results":[]}':'[]');
 });
 await new Promise<void>(resolve=>library.listen(8645,photosHostOf(),()=>resolve()));
 // The Company's main Agent, whose Team chat the app opens on and Lead's dock shows.
 fake=await laneHermes();
 // Its quick commands alias (#3707 closing slice): the walk measures the rows and, for an Administrator, the forms.
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{quick_commands:{weekly:{type:'alias',target:'/goal Write the weekly report'}}},credentials:{}});
 // Usage's busiest hours (#3707 closing slice): one session with tokens and the Engine's ranked tools and Skills.
 fake.settings.sessions.set('walk-usage',{profile,messages:[{role:'assistant',tool_calls:[
  {function:{name:'web_search',arguments:'{"query":"weekly report"}'}},
  {function:{name:'skill_view',arguments:'{"name":"weekly-report"}'}},
 ]}],input_tokens:1200,output_tokens:12,model:'openai-codex/gpt-5.5',started_at:Date.now()/1000-3600});
 // Its shared space, as the worker gives every Company one (tests/shared-space.ts): without it the Engine's keys are unread,
 // and Settings › Tools draws no key group and no web search picker (#3707, the Tools and safety slice).
 await giveSharedSpace(fake,company);
 await query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
  select 'a3701000-0000-4000-8000-000000000001','${company}',gen_random_uuid(),'Lead',true,'${profile}'
  where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default);
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
  on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false`);
 // The Plan board the walk opens in the Work page's Plan tab (#3702): three lists the whole Company sees, a card with a due
 // date, so the Timeline and the Calendar draw it.
 await query(`insert into plan_board.boards(id,company_id,name,made_by) values('${planBoard}','${company}','Walked board','20000000-0000-0000-0000-000000000001') on conflict do nothing;
  insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values
   ('71000000-0000-4000-8000-000000003702','${company}','${planBoard}','Ideas',2^47,'20000000-0000-0000-0000-000000000001'),
   ('71000000-0000-4000-8000-000000003703','${company}','${planBoard}','In production',2^47+16384,'20000000-0000-0000-0000-000000000001'),
   ('71000000-0000-4000-8000-000000003704','${company}','${planBoard}','Scheduled',2^47+32768,'20000000-0000-0000-0000-000000000001') on conflict do nothing;
  insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by,due_at) values
   ('72000000-0000-4000-8000-000000003702','${company}','${planBoard}','71000000-0000-4000-8000-000000003702','Brief the next reel',2^47,'20000000-0000-0000-0000-000000000001',now()+interval '1 day'),
   ('72000000-0000-4000-8000-000000003703','${company}','${planBoard}','71000000-0000-4000-8000-000000003703','Design the carousel',2^47,'20000000-0000-0000-0000-000000000001',null) on conflict do nothing;
  insert into plan_board.members(company_id,board_id,person_id,role,added_by) values('${company}','${planBoard}','20000000-0000-0000-0000-000000000001','admin','20000000-0000-0000-0000-000000000001') on conflict do nothing`);
 // The card the walk opens (#3703) holds one of each part: a label, a description long enough to fold, a checklist and
 // a comment; the Manager and the Contributor are Members of its board, so their walks draw what a writer is offered.
 // The Administrator is on the card and watches it (#3771), so Add's menu is walked with each label its Join and Watch
 // rows draw (Leave and ◉ Watching for them, Join and Watch for the others) without the walk pressing either.
 const omar='20000000-0000-0000-0000-000000000001', card='72000000-0000-4000-8000-000000003702';
 await query(`update plan_board.cards set description=repeat('A line of the brief, said again. ',30) where id='${card}';
  insert into plan_board.labels(id,company_id,board_id,name,colour,created_by) values('73000000-0000-4000-8000-000000003702','${company}','${planBoard}','Video','green','${omar}') on conflict do nothing;
  insert into plan_board.card_labels(company_id,board_id,card_id,label_id) values('${company}','${planBoard}','${card}','73000000-0000-4000-8000-000000003702') on conflict do nothing;
  insert into plan_board.members(company_id,board_id,person_id,role,added_by) values('${company}','${planBoard}','20000000-0000-0000-0000-000000000002','member','${omar}'),('${company}','${planBoard}','20000000-0000-0000-0000-000000000003','member','${omar}') on conflict do nothing;
  insert into plan_board.checklists(id,company_id,board_id,card_id,name,position,created_by) values('74000000-0000-4000-8000-000000003702','${company}','${planBoard}','${card}','Shots',1,'${omar}') on conflict do nothing;
  insert into plan_board.checklist_items(id,company_id,board_id,checklist_id,name,position,created_by) values('75000000-0000-4000-8000-000000003702','${company}','${planBoard}','74000000-0000-4000-8000-000000003702','The opening shot',1,'${omar}') on conflict do nothing;
  insert into plan_board.comments(id,company_id,board_id,card_id,person_id,body) values('76000000-0000-4000-8000-000000003702','${company}','${planBoard}','${card}','${omar}','The script is in.') on conflict do nothing;
  insert into plan_board.card_watchers(company_id,board_id,card_id,person_id) values('${company}','${planBoard}','${card}','${omar}') on conflict do nothing`);
 // The pages around the board (#3704) are walked with what they draw for the Administrator (#3764): a card of theirs in
 // Your cards, an entry in Your activity and unread notifications on the bell. The card walks before them used to leave
 // these behind, and a retry, which starts from the seed, walked the pages empty.
 await query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) values('${company}','${planBoard}','${card}','${omar}','${omar}') on conflict do nothing;
  insert into plan_board.activity(company_id,board_id,list_id,card_id,person_id,kind,after) values
   ('${company}','${planBoard}','71000000-0000-4000-8000-000000003702','${card}','${omar}','card.created','{"name":"Brief the next reel"}'),
   ('${company}','${planBoard}','71000000-0000-4000-8000-000000003703','72000000-0000-4000-8000-000000003703','${omar}','card.created','{"name":"Design the carousel"}');
  insert into plan_board.notifications(company_id,person_id,board_id,card_id,actor_id,kind) select '${company}','${omar}','${planBoard}','${card}',actor,'addedToCard'
   from unnest(array['20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003']::uuid[]) actor`);
 lead=(await laneRowsAsync<{id:string}>(`select id from public.hermes_agents where company_id='${company}' and is_default`))[0].id;
 const schema=JSON.parse(readFileSync('tests/engine-schema.json','utf8'));
 fake.settings.configDefaults=schema.defaults; fake.settings.configSchema={fields:schema.schema,category_order:[]};
 // Its approval policy and the sites it never opens (#3707, the Tools and safety slice), with the longest items each list
 // holds, so the chips wrap at both sizes.
 fake.settings.profiles.set(scoutProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,credentials:{},display_name:'Scout',config:{
  approvals:{mode:'manual',denial_breaker_threshold:5,deny:['rm -rf *','git push --force*',`curl ${'https://a-very-long-address-the-agent-must-never-fetch.example.com/'.repeat(3)}*`]},
  security:{redact_secrets:true,website_blocklist:{enabled:true,domains:['*.onion','an-unusually-long-subdomain-name-for-a-site-the-agents-must-not-open.example.com','pastebin.com']}},
  // A personality given in a chat that the tab does not offer, and a time zone with a long name (#3707, the Models slice).
  display:{personality:'shakespeare'},timezone:'America/Argentina/ComodRivadavia',
  quick_commands:{weekly:{type:'alias',target:'/goal Write the weekly report'}}}});
 // A subscription with a long model name and its usage nearly out (#3707, the Models slice), so the Mixture of Agents
 // editor and the account's meters are walked at both sizes.
 fake.settings.defaultCredentials['openai-codex']='codex-token-layout-walk-0123';
 fake.settings.subscriptionModels['openai-codex']=['gpt-5.5','gpt-5.5-codex-max-with-an-unusually-long-model-name-preview'];
 fake.settings.defaultPool['openai-codex']=[{id:'c0dexw',label:'walk@example.com',auth_type:'oauth',source:'device_code',priority:0,access_token:'codex-token-layout-walk-0123'}];
 fake.settings.providerUsage['openai-codex']={windows:[{label:'Session',used_percent:94,resets_at:new Date(Date.now()+3*3600e3).toISOString(),scope:'account'},
  {label:'A weekly window with an unusually long name for its models',used_percent:12,resets_at:null,scope:'model'}]};
 // The web search keys the pinned release lists (hermes_cli/config_defaults.py), so Settings › Tools draws its Web search
 // group with the picker every Agent searches with.
 fake.settings.envRows=[...fake.settings.envRows,{env:'TAVILY_API_KEY',provider:'',label:'',primary:false,password:true,category:'tool',
  description:'Tavily API key for AI-native web search and extract (optional — keyless works when Tavily is selected)',url:'https://app.tavily.com/home',tools:['web_search','web_extract']}];
 fake.settings.learnedSkills.set(scoutProfile,new Set(['weekly-report-for-the-board-and-the-team']));
 // One incoming webhook, on the Agent whose Tools tab the walk opens (#4203).
 giveWebhook(fake.settings,scoutProfile,'weekly-lead-from-the-website-form',{events:['form.submitted','lead.created'],prompt:'A new lead arrived: add it to Triage and tell the account manager in the team chat.'});
 fake.settings.memory.set(scoutProfile,{memory:['Drafts go to Mona by 4 PM, and the board pack goes out on the last Thursday of the month.'],profile:['Karim prefers short replies.']});
 fake.settings.learnedAt.set(`${scoutProfile}:memory:memory:0`,Date.UTC(2026,11,1,9)/1000);
 // Its Routines (#3707, the Routines slice): one with every run option set, the longest words each may hold, and one it
 // follows, so the row's facts, the "How it runs" form and the In a chat card are walked at both sizes.
 const nextRun=`${new Date(Date.now()+864e5).toISOString().slice(0,10)}T09:00:00.000Z`;
 const routine=(id:string,name:string,extra:object)=>({id,name,prompt:name,skills:[],skill:null,model:null,provider:null,schedule:{kind:'cron',expr:'0 9 * * 1',display:'0 9 * * 1'},schedule_display:'0 9 * * 1',
  repeat:{times:null,completed:0},enabled:true,state:'scheduled',paused_at:null,paused_reason:null,created_at:'2026-11-20T08:00:00Z',next_run_at:nextRun,last_run_at:null,last_status:null,last_error:null,
  deliver:'local',origin:null,timezone:'UTC',...extra});
 fake.settings.cronTargets=[{id:'telegram',name:'Telegram',home_target_set:true,home_env_var:null},{id:'discord',name:'Discord',home_target_set:false,home_env_var:'DISCORD_HOME_CHANNEL'}];
 fake.settings.cron.set(scoutProfile,[routine('3707a0000001','Collect the numbers from every channel the Company runs',{}),
  routine('3707a0000002','Write the weekly report for the board and the whole team from what the numbers say',{repeat:{times:12,completed:3},grace_minutes:90,catch_up:false,reasoning_effort:'xhigh',
   enabled_toolsets:['web','file'],deliver:'local,telegram',failure_deliver:'bot-chat',monitor_url:'https://example.com/a-very-long-pricing-page-address-that-the-agent-watches-every-week',context_from:['3707a0000001']})]);
 await query(`insert into public.agent_profiles(agent_id,company_id) values ('${scout}','${company}') on conflict do nothing;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${scout}','${company}',gen_random_uuid(),'Scout',false,'${scoutProfile}') on conflict do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',person,'${scout}' from unnest(array['${givenScout.join("','")}']::uuid[]) person on conflict do nothing`);
});
test.afterAll(async()=>{ await fake?.close(); await new Promise(resolve=>library?.close(resolve)); });

async function opened(browser:Browser,email:string,size:{width:number,height:number}) {
 const context=await browser.newContext({viewport:size,hasTouch:size.width<768});
 const page=await context.newPage();
 await signIn(page,email,`/c/${slug}/chats`);
 return {page,errors:consoleErrors(page),close:()=>context.close()};
}
// Chats opens on the Team chat, whose own head takes the frame head's place at both sizes (app/conversation/head.css,
// #3796, #3797): the page is drawn once that head shows, and the frame head is only in the page, hidden (#3828).
const chats=async(page:Page)=>{ await page.goto(`/c/${slug}/chats`); await expect(page.locator('.frame-head')).toBeAttached(); await expect(page.locator('.team-chat .chat__top')).toBeVisible(); };
// The faults are planted into the shell's rail (the tab bar on a phone) only once React has hydrated it (#3746): `.frame-head`
// shows from the server's HTML, and on a busy runner React had not hydrated the rail yet when the planted nodes went into it,
// so it met elements its server HTML did not hold and reported React error #418 (`args[]=HTML`), one run in ten.
const plant=async(page:Page)=>{ await expect(page.locator(page.viewportSize()!.width<768?'.shell-tabbar':'.shell-rail')).toBeWired(); await page.evaluate(plantFaults); };

test('each count goes red on a planted fault, at both sizes',async({browser})=>{
 for(const size of sizes){
  const {page,errors,close}=await opened(browser,'omar@example.com',size);
  await chats(page);
  expect(faultsIn(await measure(page)),`the page is clean before the plant at ${size.width}`).toEqual([]);
  const before=errors.length;
  await plant(page);
  const found=await measure(page);
  for(const count of counts){
   // On a computer a small target is no fault (the rule is a finger's); the page's width is said below.
   if(count==='sideways'||count==='small'&&size.width>=768) continue;
   expect(found[count].join('\n'),`${count} at ${size.width}`).toContain('Planted');
  }
  // Too wide, too tall (the app's page itself scrolls neither way), and a part that scrolls on past its end (#4138).
  expect(found.sideways).toHaveLength(3);
  expect(errors.slice(before)).toContain('A planted console error');
  // What a walk says of them: in its first line the element and the screen, and neither who walked nor how wide (#4182).
  const faults=faultsIn(found).map(fault=>({state:'the planted page',fault}));
  let said='';
  try { expectNoFaults(faults,`Administrator at ${size.width}`); } catch(error) { said=(error as Error).message; }
  expect(said.split('\n').slice(0,2)).toEqual([`${faults.map(({fault})=>fault).sort((a,b)=>a.localeCompare(b))[0]}, on the planted page`,`Administrator at ${size.width}: ${faults.length} faults`]);
  await close();
 }
});

// The states the shell opens over the Chats page, each from a fresh page: what opens it, and what shows it opened.
type State={name:string,open:(page:Page)=>Promise<unknown>};
const desktop:State[]=[
 // #3706: the top bar's bell, drawn a moment after the page (its first count waits 1.5s, app/shell-bell.tsx).
 {name:'the bell',open:async page=>{ const bell=page.locator('.shell-top').getByRole('button',{name:/^Notifications/}); await expect(bell).toBeVisible({timeout:10000}); await bell.click(); await expect(page.getByRole('dialog',{name:'Notifications'})).toBeVisible(); }},
 {name:'the search box',open:async page=>{ await page.keyboard.press('ControlOrMeta+k'); await expect(page.getByRole('dialog')).toBeVisible(); }},
 {name:'the search box, searching',open:async page=>{ await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('dialog').getByRole('combobox').fill('a'); await expect(page.getByRole('option').first()).toBeVisible(); }},
 {name:"Lead's dock",open:async page=>{ await page.keyboard.press('ControlOrMeta+j'); await expect(page.locator('.lead-dock')).toBeVisible(); }},
 {name:'More',open:async page=>{ await page.locator('#btn-more').click(); await expect(page.locator('.shell-rail [role="menu"]')).toBeVisible(); }},
 {name:'You',open:async page=>{ await page.locator('#btn-you').click(); await expect(page.locator('.shell-rail [role="menu"]')).toBeVisible(); }},
 {name:'the Company menu',open:async page=>{ await page.locator('.shell-rail').getByRole('button',{name:'Choose company'}).click(); await expect(page.getByRole('menu')).toBeVisible(); }},
 {name:'the panel folded',open:async page=>{ await page.getByRole('button',{name:'Hide the side panel'}).click(); await expect(page.locator('.gw[data-panel="0"]')).toBeVisible(); }},
 {name:'Settings',open:async page=>{ await page.locator('#btn-settings').click(); await expect(page).toHaveURL(/\/settings/); await expect(page.getByRole('main',{name:'Settings'})).toBeVisible(); }},
];
const phone:State[]=[
 {name:'the search box',open:async page=>{ await page.locator('.m-top-end').getByRole('button',{name:'Search'}).click(); await expect(page.getByRole('dialog')).toBeVisible(); }},
 {name:'the search box, searching',open:async page=>{ await page.locator('.m-top-end').getByRole('button',{name:'Search'}).click(); await page.getByRole('dialog').getByRole('combobox').fill('a'); await expect(page.getByRole('option').first()).toBeVisible(); }},
 {name:"Lead's dock",open:async page=>{ await page.locator('.m-lead').click(); await expect(page.locator('.lead-dock')).toBeVisible(); }},
 {name:'the drawer',open:async page=>{ await page.locator('.mobile-menu').click(); await expect(page.locator('.sidebar.is-open')).toBeVisible(); }},
 {name:'More',open:async page=>{ await page.locator('#tab-more').click(); await expect(page.locator('.shell-tabbar [role="menu"]')).toBeVisible(); }},
 {name:'Settings',open:async page=>{ await page.locator('.mobile-menu').click(); await page.locator('#drawer-settings').click(); await expect(page).toHaveURL(/\/settings/); await expect(page.getByRole('main',{name:'Settings'})).toBeVisible(); }},
];

for(const [role,email] of roles) for(const size of sizes){
 test(`the walk, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(420000);
  const {page,errors,close}=await opened(browser,email,size);
  const narrow=size.width<768;
  const found:Fault[]=[];
  const walk=async(state:string,parts?:string,beyond?:string)=>{ for(const fault of faultsIn(await measureScrolled(page,{...(parts?{parts}:{}),...(beyond?{beyond}:{})}))) found.push({state,fault}); };
  // The Routines and Tools tabs' own parts (#3707, the Routines and the Tools and safety slices) are measured with the shell:
  // a Routine's facts, its "How it runs" form, the In a chat card, "Before a risky step" and "Safety and network" are drawn in
  // the page, which the shell's parts do not hold.
  const routinesTab=`/c/${slug}/agents/${scout}/routines`, toolsTab=`/c/${slug}/agents/${scout}/tools`, settingsTab=`/c/${slug}/agents/${scout}/settings`, withPage=`${shellParts}, .ag-page`;
  // Settings' own content, its panels and controls, with no part left out: the closing slice's changed parts are measured
  // whole while every scroll frame of Settings walks through each screenful.
  const settingsScroll=`${shellParts}, .sov`, allParts=':not(*)';
  const walkPart=async(state:string,only:string)=>{ for(const fault of faultsIn(await measureScrolled(page,{parts:settingsScroll,beyond:allParts,only:`${shellParts}, ${only}`}))) found.push({state,fault}); };
  await chats(page);
  // Every place the rail (the tab bar) and its More menu open, read from the shell itself, so a place added later is walked.
  const places=narrow?'.shell-tabbar':'.shell-rail';
  const more=narrow?'#tab-more':'#btn-more';
  const shown=await page.locator(`${places} a[href^="/c/"]`).evaluateAll(links=>links.map(link=>link.getAttribute('href')!));
  await page.locator(more).click();
  const fromMore=await page.locator(`${places} [role="menu"] a[href^="/c/"]`).evaluateAll(links=>links.map(link=>link.getAttribute('href')!));
  expect(new Set([...shown,...fromMore]).size,'the places walked').toBeGreaterThan(4);
  // The main Agent's page, each of its nine tabs (#3707), and Settings' Everything the Engine can do, for the Roles that have it.
  const addresses=[...new Set([...shown,...fromMore,...agentTabs.map(tab=>`/c/${slug}/agents/${lead}${tab}`),...scoutTabs.map(tab=>`/c/${slug}/agents/${scout}${tab}`),`/c/${slug}/settings?section=capabilities`])];
  for(const address of addresses){
   await page.goto(address); await expect(page.locator('.frame-head').first()).toBeAttached();
   await walk(address,[routinesTab,toolsTab,settingsTab].includes(address)?withPage:undefined);
  }
  // An Administrator's long-term memory setup, opened on the Agent with its own profile.
  if(role==='Administrator') {
   await page.goto(`/c/${slug}/agents/${scout}/memory`);
   await page.getByRole('radiogroup',{name:'Long-term memory'}).getByRole('radio',{name:/^retaindb/}).click();
   await expect(page.getByRole('form',{name:'Set up retaindb'})).toBeVisible();
   await walk('the long-term memory setup');
   // How a Routine runs, open on its row, and a Routine from a blueprint with its slots (#3707, the Routines slice).
   await page.goto(routinesTab);
   await openedRow(page.locator('.rt-row').filter({hasText:'Write the weekly report'}));
   await page.getByRole('button',{name:/^How Write the weekly report/}).click();
   await expect(page.getByRole('form',{name:'How it runs'})).toBeVisible();
   await expect(page.getByRole('checkbox',{name:'Telegram'})).toBeVisible();
   await walk('how a Routine runs',withPage);
   await page.goto(`/c/${slug}/settings?section=routines`);
   await page.getByRole('main',{name:'Settings'}).getByRole('button',{name:'Start from a blueprint'}).click();
   const blueprint=page.getByRole('form',{name:'Start from a blueprint'});
   const agentPick=blueprint.getByRole('combobox',{name:'Agent'});
   if(await agentPick.count()) await agentPick.selectOption({label:'Scout'});
   await blueprint.getByRole('combobox',{name:'Blueprint'}).selectOption({label:'Custom reminder'});
   await expect(blueprint.getByRole('combobox',{name:'Repeat on'})).toBeVisible();
   await walk('a Routine from a blueprint');
   // Never ask, waiting for its confirmation, and Settings › Tools' web search picker (#3707, the Tools and safety slice).
   await page.goto(toolsTab);
   await page.getByRole('radiogroup',{name:'Approval mode'}).getByRole('radio',{name:/^Never ask/}).click();
   await expect(page.getByRole('alertdialog')).toBeVisible();
   await walk('never ask, waiting for its confirmation',withPage);
   await page.goto(`/c/${slug}/settings?section=tools`);
   await expect(page.getByRole('combobox',{name:'Web search uses'})).toBeVisible();
   await walk('the web search picker');
   // The Mixture of Agents editor with an adviser added, and an account's usage meters (#3707, the Models slice).
   await page.goto(`/c/${slug}/settings?section=models`);
   await page.getByRole('button',{name:/^Mixture of Agents/}).click();
   await page.getByRole('button',{name:'Add an adviser'}).click();
   await expect(page.getByRole('combobox',{name:'Adviser 3'})).toBeVisible();
   await walk('the Mixture of Agents preset');
   // The account's meters are drawn inline, with no row to open (#4040), so its own box is what this state measures.
   const account='#pv-d-sub-openai-codex-c0dexw';
   await expect(page.locator(account).getByRole('meter',{name:/^Session 94% spent/})).toBeVisible();
   await walkPart('an account\'s usage meters',account);
   // The closing slice's Agent webhook form and delete question (#3707).
   await page.goto(toolsTab);
   const webhook=page.getByRole('region',{name:'Webhooks that wake it'});
   await expect(webhook.getByRole('list',{name:'Webhooks that wake it'})).toContainText('weekly-lead-from-the-website-form');
   await webhook.getByRole('button',{name:'Add a webhook'}).click();
   await expect(webhook.getByLabel('Name',{exact:true})).toBeVisible();
   await walk('the webhook form',withPage);
   await webhook.getByRole('button',{name:'Cancel'}).click();
   await webhook.getByRole('button',{name:'Delete',exact:true}).click();
   await expect(webhook.getByRole('group',{name:/^Delete /})).toBeVisible();
   await walk('the webhook delete question',withPage);
   // Settings › Engine logs and system, with a diagnostic action's output (#3707).
   await page.goto(`/c/${slug}/settings?section=hermes`);
   await expect(page.getByRole('heading',{name:'Engine logs and system (advanced)'})).toBeVisible({timeout:20000});
   await expect(page.getByRole('list',{name:'Logs'}).getByRole('listitem')).toHaveCount(2,{timeout:20000});
   await expect(page.getByText('1.1.0')).toBeVisible();
   await page.getByRole('button',{name:'Run the doctor'}).click();
   await expect(page.getByRole('status').filter({hasText:'doctor: all checks passed'})).toBeVisible();
   await walkPart('the Engine logs and system','.sov-page');
  }
  // The closing slice's Settings sections (#3707), measured with their own panels and controls at every stop: Apps'
  // Editors and the API, Providers' sub-agent routing list, Usage's busiest hours, and Your profile's pets note.
  if(role!=='Viewer'){
   await page.goto(`/c/${slug}/settings?section=apps`);
   await expect(page.getByRole('region',{name:'Editors and the API'}).getByRole('button',{name:'Copy address'})).toHaveCount(2,{timeout:20000});
   await walkPart('Settings Apps editors and the API','section[aria-labelledby="ap-h-editors"], section[aria-labelledby="ap-h-plugins"]');
   await page.goto(`/c/${slug}/settings?section=models`);
   const routing=page.getByRole('button',{name:/^Send sub-tasks to/});
   await expect(routing).toContainText('Default',{timeout:30000});
   await routing.click();
   await expect(page.getByRole('region',{name:/^Send sub-tasks to/})).toBeVisible();
   await walkPart('Settings Providers sub-agent routing','#md-routing');
  }
  if(role==='Administrator'||role==='Manager'){
   await page.goto(`/c/${slug}/settings?section=usage`);
   await expect(page.getByRole('region',{name:'Busiest hours'}).getByRole('group')).toBeVisible({timeout:30000});
   await walkPart('Settings Usage busiest hours','section[aria-labelledby="use-h-hours"]');
  }
  // #4130: Your profile no longer draws a pets box. #3706: the Chats screens the rail does not name: All conversations, Inbox's mentions and Board updates, the new-chat
  // page; and, for a role that writes, a private Conversation of its own with its "+" menu, "Link a conversation" and
  // the "/" list open (a Viewer has no private Conversation, GLOSSARY).
  for(const address of [`/c/${slug}/conversations`,`/c/${slug}/approvals?view=mentions`,`/c/${slug}/approvals?view=updates`,`/c/${slug}/chat`]){
   await page.goto(address); await expect(page.locator('.frame-head').first()).toBeAttached();
   await walk(address);
  }
  if(role!=='Viewer'){
   await page.goto(`/c/${slug}/chat`);
   const box=page.getByRole('textbox',{name:/^(Write to|Message)/}).last();
   await box.fill(`Walk the private conversation as ${role}.`); await box.press('Enter');
   await page.waitForURL(/\/conversations\/[0-9a-f-]{36}/,{timeout:60000});
   await expect(page.getByText(`Walk the private conversation as ${role}.`).filter({visible:true}).first()).toBeVisible({timeout:30000});
   await walk('a private conversation');
   const conversation=page.url();
   // This chat's own options and context gauge, opened in the Agent's Activity tab (#3707 closing slice, #4042): on a
   // phone the details panel covers the chat until the title pill opens it.
   const details=page.getByRole('complementary',{name:'Details: Lead',exact:true});
   if(narrow) await page.locator('.chat__top .dp-toggle').click();
   else if(await page.locator('#btn-details').getAttribute('aria-pressed')==='false') await page.locator('#btn-details').click();
   await expect(details).toBeVisible();
   // Of this chat's own row: each chat's button comes with its own read, so the first one shown is not always the same.
   const row=details.locator(`[data-conversation="${new URL(conversation).pathname.split('/').pop()}"]`), options=row.getByRole('button',{name:'This chat’s options'});
   await expect(options).toBeVisible({timeout:20000});
   await options.click();
   await expect(row.getByRole('region',{name:'This chat’s options'})).toBeVisible();
   await walk('the chat options',`${shellParts}, .chat-options`);
   await options.click();
   await expect(row.getByRole('region',{name:'This chat’s options'})).toHaveCount(0);
   if(narrow) await details.getByRole('button',{name:'Close details'}).click();
   await page.getByRole('button',{name:/^More: attach/}).click();
   await walk('the + menu');
   const link=page.getByRole('menuitem',{name:'Link a conversation…'});
   if(await link.count()){ await link.click(); await expect(page.getByRole('menu',{name:'Link a conversation'})).toBeVisible(); await walk('Link a conversation'); }
   await page.goto(conversation);
   const again=page.getByRole('textbox',{name:/^(Write to|Message)/}).last();
   await again.fill('/'); await expect(page.getByRole('listbox',{name:'Commands and Skills'})).toBeVisible({timeout:20000});
   await walk('the / list');
  }
  for(const state of narrow?phone:desktop){
   await chats(page);
   await state.open(page);
   await walk(state.name);
  }
  expectNoFaults(found,`${role} at ${size.width}`);
  expect(errors,`the console, ${role} at ${size.width}`).toEqual([]);
  await close();
 });
}

// #3702: the Plan board's board and its six views in the Work page's Plan tab, walked inside its frame as the shell is:
// its head (the Work page's one row on a computer), the list pager, the filter's banner, each list's head and foot, a view's
// bar, and what opens from them (the Views menu, the filter, a member's card), for each role at both sizes. The Map view is
// a Power-Up the board has off, so it is not offered.
const boardParts='.board-head, .list-pager, .filter-banner, .board .list-head, .board .list-foot, .view-bar, #views-menu, #filter-panel, .face-card, [role="menu"]';
const views=['table','calendar','timeline','dashboard','board'];
for(const [role,email] of roles) for(const size of sizes){
 test(`the Plan board's walk, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(240000);
  const {page,errors,close}=await opened(browser,email,size);
  const phone=size.width<768;
  const found:Fault[]=[];
  await page.goto(`/c/${slug}/plan/b/${planBoard}`);
  const inner=page.frameLocator('iframe[name="gw-plan"]');
  await expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false');
  // The frame's document is the one the iframe holds now: its address changes as the board is drawn.
  const frame=async()=>(await (await page.locator('iframe[name="gw-plan"]').elementHandle())!.contentFrame())!;
  const walk=async(state:string)=>{
   await motionEnded(inner.locator('html'),'the Plan board',{subtree:true,timeout:5000});
   const layout=await (await frame()).evaluate(measureLayout,{phone,parts:boardParts,beyond:':not(*)'});
   for(const fault of faultsIn(layout)) found.push({state,fault});
  };
  await walk('the board');
  for(const view of views){
   await inner.locator('#views-button').click();
   await walk(`the Views menu, before ${view}`);
   await inner.locator(`#views-menu .views-item[data-view="${view}"]`).click();
   await expect(inner.locator('#canvas')).toHaveAttribute('data-view',view);
   await walk(`the ${view} view`);
  }
  await inner.locator('#filter-button').click();
  await expect(inner.locator('#filter-panel')).toBeVisible();
  await walk('the filter');
  await page.keyboard.press('Escape');
  await page.goto(`/c/${slug}/plan/b/${planBoard}?filter=keyword:brief`);
  await expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false');
  await walk('the board, filtered');
  if(!phone){
   await inner.locator('#board-members .face').first().click();
   await expect(inner.locator('#face-card')).toBeVisible();
   await walk("a member's card");
  }
  expectNoFaults(found,`${role} at ${size.width}`);
  expect(errors,`the console, ${role} at ${size.width}`).toEqual([]);
  await close();
 });
}

// #4547: the board's name is the control that opens the switcher, so its head is walked with a name far longer than it
// has room for, in Arabic and in English, on a phone, a narrow window and a computer; and so are the switcher and the
// Create board form it opens over the board.
const longNames={Arabic:'خطة محتوى الموسم الجديد بكل حملاته ومنشوراته ومقاطعه القصيرة وما يتبعها من رسائل بريدية وإعلانات',
 English:'The content plan of the new season with every campaign, reel, carousel and newsletter that follows it'};
for(const size of [{width:390,height:844},{width:900,height:900},{width:1440,height:900}]) {
 test(`the board's head with a long name, its switcher and Create board, at ${size.width} (#4547)`,async({browser})=>{
  const {page,errors,close}=await opened(browser,'omar@example.com',size);
  const phone=size.width<768, found:Fault[]=[];
  const [{name:was}]=await laneRowsAsync(`select name from plan_board.boards where id='${planBoard}'`) as Array<{name:string}>;
  const inner=page.frameLocator('iframe[name="gw-plan"]');
  const walk=async(state:string)=>{
   await motionEnded(inner.locator('html'),'the Plan board',{subtree:true,timeout:5000});
   const at=(await (await page.locator('iframe[name="gw-plan"]').elementHandle())!.contentFrame())!;
   const layout=await at.evaluate(measureLayout,{phone,parts:'.board-head, #switcher, #create-board',beyond:':not(*)'});
   for(const fault of faultsIn(layout)) found.push({state,fault});
  };
  try {
   for(const [script,name] of Object.entries(longNames)) {
    await query(`update plan_board.boards set name='${name}' where id='${planBoard}'`);
    await page.goto(`/c/${slug}/plan/b/${planBoard}`);
    await expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false');
    await expect(inner.locator('#switcher-button')).toHaveAttribute('title',name);
    await walk(`the head, ${script}`);
    // What follows the name stays on the screen, past the name's end.
    const head=(await inner.locator('.board-head').boundingBox())!, menu=(await inner.locator('#board-menu-button').boundingBox())!;
    expect(menu.x+menu.width,`the menu button, ${script}`).toBeLessThanOrEqual(head.x+head.width);
    await inner.locator('#switcher-button').click();
    await expect(inner.locator('#switcher .switch-board').first()).toBeVisible();
    await walk(`the switcher, ${script}`);
    await inner.locator('#switch-create-board').click();
    await expect(inner.locator('#create-board')).toBeVisible();
    await walk(`Create board, ${script}`);
    await page.keyboard.press('Escape');
   }
  } finally { await query(`update plan_board.boards set name='${was}' where id='${planBoard}'`); }
  expectNoFaults(found,`the board's head at ${size.width}`);
  expect(errors,`the console at ${size.width}`).toEqual([]);
  await close();
 });
}

// #3703: the card in the new look, walked inside the Plan tab's frame: the card (a side peek on a computer, then open
// full; a phone's whole screen), and each popover, menu and picker its buttons open, for each role at both sizes. Every
// popover opens inside the window: neither the frame's page nor the shell's scrolls.
const cardParts='.card-window, .card-back .popover, .card-window [role="menu"], .reaction-picker';
const walkedCard='72000000-0000-4000-8000-000000003702';
for(const [role,email] of roles) for(const size of sizes){
 test(`the card's walk, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(600000);
  const {page,errors,close}=await opened(browser,email,size);
  const phone=size.width<768;
  const found:Fault[]=[];
  await page.goto(`/c/${slug}/plan/c/${walkedCard}`);
  const inner=page.frameLocator('iframe[name="gw-plan"]');
  const card=inner.locator('.card-window');
  await expect(card.getByRole('button',{name:'Close the card'})).toBeVisible({timeout:15000});
  const frame=async()=>(await (await page.locator('iframe[name="gw-plan"]').elementHandle())!.contentFrame())!;
  const scrolled=async()=>[...await (await frame()).evaluate(()=>[scrollX,scrollY]),...await page.evaluate(()=>[scrollX,scrollY])];
  const walk=async(state:string)=>{
   await motionEnded(inner.locator('html'),'the Plan board',{subtree:true,timeout:5000});
   const layout=await (await frame()).evaluate(measureLayout,{phone,parts:cardParts,beyond:':not(*)'});
   for(const fault of faultsIn(layout)) found.push({state,fault});
   const moved=await scrolled();
   if(moved.some(Boolean)) found.push({state,fault:`the page scrolled (${moved.join(', ')})`});
  };
  // Each button that opens a popover or a menu, by its place in the card; Show more and the emoji picker too.
  const openers=async()=>card.evaluate(box=>[...box.querySelectorAll('[aria-haspopup][data-focus], [data-focus="description-fold"], [data-focus^="react-"]')]
   .filter(one=>one.checkVisibility()&&!(one as HTMLButtonElement).disabled).map(one=>one.getAttribute('data-focus')!));
  // What an opened popover opens in turn: each row of Add's menu that opens a popover (Labels, Dates, …) and the picker's
  // More emoji. Join and Watch open nothing and change the card (#3771): a walk that pressed Join took the Administrator
  // off their card, and the pages around the board after it drew Your cards empty.
  const nested=async()=>card.evaluate(box=>[...box.querySelectorAll('.card-add-menu .card-add-row[aria-haspopup][data-focus], .picker [data-focus^="more-emoji-"]')]
   .filter(one=>one.checkVisibility()&&!(one as HTMLButtonElement).disabled).map(one=>one.getAttribute('data-focus')!));
  const again=async()=>{ if(!await card.isVisible()) { await page.goto(`/c/${slug}/plan/c/${walkedCard}`); await expect(card).toBeVisible(); } };
  let walked=0;
  // The walk only looks (#3771): who is on the card is the same after it, or a later test walks pages that lost it.
  const onCard=async()=>(await laneRowsAsync<{person_id:string}>(`select person_id from plan_board.card_members where card_id='${walkedCard}' order by person_id`)).map(row=>row.person_id);
  const membersBefore=await onCard();
  // The card draws its parts as its reads answer: Add is looked for once it has settled.
  await settled(card,'the open card');
  if(role!=='Viewer') await expect.poll(openers,{message:`${role} is offered a writer's Add`}).toContain('add-action');
  for(const look of phone?['']:['peek','full']){
   if(look==='full') await card.getByRole('button',{name:'Open full'}).click();
   await walk(`the card${look?`, ${look}`:''}`);
   // Each part of the card that scrolls, a screenful at a time to its end, measured at every stop; then back to the top.
   for(let step=1;step<50;step++){
    const moved=await (await frame()).evaluate(step=>{
     let moved=false;
     for(const node of [...document.querySelectorAll('.card-window, .card-window *')].filter(one=>/auto|scroll/.test(getComputedStyle(one).overflowY)&&one.scrollHeight>one.clientHeight+1)){
      const to=Math.min(step*node.clientHeight,node.scrollHeight-node.clientHeight);
      if(Math.abs(node.scrollTop-to)>1){ node.scrollTop=to; moved=true; }
     }
     return moved;
    },step);
    if(!moved) break;
    await walk(`the card${look?`, ${look}`:''}, scrolled ${step}`);
   }
   await (await frame()).evaluate(()=>{ for(const node of document.querySelectorAll('.card-window, .card-window *')) node.scrollTop=0; });
   for(const opener of await openers()){
    const button=card.locator(`[data-focus="${opener}"]`).first();
    if(!await button.isVisible().catch(()=>false)) continue;
    // The card redraws as it reads its parts: the click finds the button again each try.
    await button.click({timeout:10000});
    walked++;
    await walk(`${opener}${look?`, ${look}`:''}`);
    const inside=await nested();
    await page.keyboard.press('Escape');
    await again();
    for(const inner of inside){
     await card.locator(`[data-focus="${opener}"]`).first().click({timeout:10000});
     // Found inside what its parent opened: the labels section's + shares its key with Add's Labels row.
     const next=card.locator(`.card-add-menu [data-focus="${inner}"], .picker [data-focus="${inner}"]`).first();
     if(!await next.isVisible().catch(()=>false)) { await page.keyboard.press('Escape'); await again(); continue; }
     await next.click({timeout:10000});
     walked++;
     await walk(`${opener} › ${inner}${look?`, ${look}`:''}`);
     await page.keyboard.press('Escape');
     await again();
    }
   }
  }
  expect(walked,'the popovers walked').toBeGreaterThan(role==='Viewer'?1:12);
  expect(await onCard(),'the card keeps its members').toEqual(membersBefore);
  expectNoFaults(found,`${role} at ${size.width}`);
  expect(errors,`the console, ${role} at ${size.width}`).toEqual([]);
  await close();
 });
}

// #3704: the boards home, the templates, the Company's pages and the person's own in the new look, and the board menu,
// Automation (its Rules and Reports) and the Power-Ups directory, walked inside the Plan tab's frame for each role at both
// sizes; each page and each part of it that scrolls is measured at every stop to its end.
const aroundParts='.work-head, main.home, .hm-side, .hm-content, .st-app, main.wv, #board-menu, .au-overlay, #power-ups-directory, [role="dialog"]';
const aroundPages=(role:string)=>['','home','templates','cards','activity','views',...role==='Administrator'?['export','guests','abuse-reports']:[]];
const boardPages=['?automation=rules','?automation=reports','?power-ups'];
for(const [role,email] of roles) for(const size of sizes){
 test(`the Plan board's pages around the board, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(480000);
  const {page,errors,close}=await opened(browser,email,size);
  const phone=size.width<768;
  const found:Fault[]=[];
  const frame=async()=>(await (await page.locator('iframe[name="gw-plan"]').elementHandle())!.contentFrame())!;
  const walk=async(state:string)=>{
   await motionEnded(page.frameLocator('iframe[name="gw-plan"]').locator('html'),'the Plan board',{subtree:true,timeout:5000});
   for(let step=0;step<50;step++){
    const layout=await (await frame()).evaluate(measureLayout,{phone,parts:aroundParts,beyond:':not(*)'});
    for(const fault of faultsIn(layout)) found.push({state:`${state}${step?`, scrolled ${step}`:''}`,fault});
    // A screenful further down the page and each of its parts that scrolls, until none moves.
    const moved=await (await frame()).evaluate(step=>{
     let moved=false;
     for(const node of [document.scrollingElement!,...document.querySelectorAll('main *, .au-overlay *, #power-ups-directory *')].filter(one=>one===document.scrollingElement||/auto|scroll/.test(getComputedStyle(one).overflowY))){
      if(node.scrollHeight<=node.clientHeight+1) continue;
      const to=Math.min(step*node.clientHeight,node.scrollHeight-node.clientHeight);
      if(Math.abs(node.scrollTop-to)>1){ node.scrollTop=to; moved=true; }
     }
     return moved;
    },step+1);
    if(!moved) break;
   }
  };
  for(const path of aroundPages(role)){
   await page.goto(`/c/${slug}/plan${path?`/${path}`:''}`);
   await expect(page.frameLocator('iframe[name="gw-plan"]').locator('main').first()).toBeVisible();
   await settledPlan(page);
   // The Administrator's seeded unread count, card and activity (#3764, #4131) are drawn before the page is measured:
   // the app's bell reads its count after the page settles, and a page measured without them would pass without walking them.
   if(role==='Administrator'){
    const inner=page.frameLocator('iframe[name="gw-plan"]');
    if(['','home','templates','cards','activity','export'].includes(path)) await expect(page.locator('.top-bell .bell-count')).toBeVisible();
    if(path==='cards') await expect(inner.locator('.my-card-name',{hasText:'Brief the next reel'})).toBeVisible();
    // The two entries seeded for them and no more: rows left by an earlier group of this file would be counted here.
    if(path==='activity'){
     const entries=inner.locator('#my-activity a',{hasText:'Walked board'});
     await expect(entries).toHaveCount(2);
     await expect(entries.first()).toBeVisible();
     await expect(entries.last()).toBeVisible();
    }
   }
   await walk(`/${path}`);
  }
  for(const path of boardPages){
   await page.goto(`/c/${slug}/plan/b/${planBoard}${path}`);
   await expect(page.frameLocator('iframe[name="gw-plan"]').locator('#canvas')).toHaveAttribute('aria-busy','false');
   await settledPlan(page);
   await walk(path);
  }
  // The board menu, open.
  await page.goto(`/c/${slug}/plan/b/${planBoard}`);
  const inner=page.frameLocator('iframe[name="gw-plan"]');
  await expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false');
  await inner.getByRole('button',{name:'Menu',exact:true}).click();
  await expect(inner.locator('#board-menu')).toBeVisible();
  await walk('the board menu');
  expectNoFaults(found,`${role} at ${size.width}`);
  expect(errors,`the console, ${role} at ${size.width}`).toEqual([]);
  await close();
 });
}
/** The frame's page has drawn what it reads: nothing in it says it is still busy. */
async function settledPlan(page:Page) {
 const inner=page.frameLocator('iframe[name="gw-plan"]');
 await expect.poll(async()=>inner.locator('[aria-busy="true"]').count(),{timeout:15000}).toBe(0);
}

// #5035: the strip of open chats above a chat, with more long-titled tabs than fit, Arabic and English, in a narrow window and on a
// computer: as it opens, scrolled to its start, with a tab's menu open, and beside Lead's dock.
for(const size of [{width:900,height:900},{width:1440,height:900}]) {
 test(`the open chats' tabs with long titles, their menu and Lead's dock, at ${size.width} (#5035)`,async({browser})=>{
  const {page,errors,close}=await opened(browser,'omar@example.com',size), found:Fault[]=[];
  const walk=async(state:string)=>{ for(const fault of faultsIn(await measureScrolled(page,{sideways:true}))) found.push({state,fault}); };
  // New ids each time, as the Engine makes them (#5860): the lane's server keeps for 15 s that an Engine answered a session missing, and
  // it asks this test's new fake Engine for the ones the test before it left, before they are written here again.
  const chats=Array.from({length:9},(_,n)=>({id:randomUUID(),title:n%2?longNames.English:longNames.Arabic}));
  for(const {id,title} of chats) {
   fake.settings.sessions.set(`tabs-${id}`,{profile,messages:[{role:'user',content:title,timestamp:Date.now()/1000-3600},{role:'assistant',content:'Done.',timestamp:Date.now()/1000-3599}]});
   fake.settings.sessionTitles.set(`${profile}:tabs-${id}`,title);
  }
  await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at) values ${chats.map(({id})=>`('${id}','${company}','20000000-0000-0000-0000-000000000001','${lead}','Lead','tabs-${id}',now()-interval '1 hour',now())`).join(',')}`);
  try {
   for(const {id} of chats) { await page.goto(`/c/${slug}/conversations/${id}`); await expect(page.locator(`.chat-tab.is-current[data-tab="conversations/${id}"]`)).toBeVisible({timeout:20000}); }
   const strip=page.locator('.chat-tabs'), list=strip.locator('.chat-tabs__list');
   await expect(strip.locator('.chat-tab__t').filter({hasText:/^(The content plan|خطة محتوى)/})).toHaveCount(chats.length,{timeout:20000});
   // The open tab, the last, is in view, and the strip keeps its + and its ⋯ beside it.
   await expect(strip.locator('.chat-tab.is-current')).toBeInViewport({ratio:.99}); await expect(strip.getByRole('link',{name:'New chat'})).toBeInViewport({ratio:.99});
   expect(await list.evaluate(all=>all.scrollWidth>all.clientWidth)).toBe(true);
   // Each scrolling part is walked a screenful at a time, and is left at its start.
   await walk('the strip');
   await strip.locator('.chat-tab').first().click({button:'right'}); await expect(page.getByRole('menuitem',{name:'Close others'})).toBeVisible(); await walk("a tab's menu"); await page.keyboard.press('Escape');
   await page.keyboard.press('ControlOrMeta+j'); await expect(page.locator('.lead-dock')).toBeVisible(); await motionEnded(page.locator('.lead-dock'),"Lead's dock"); await walk("Lead's dock beside the strip");
   const dock=(await page.locator('.lead-dock').boundingBox())!, head=(await page.locator('.chat__top').first().boundingBox())!;
   expect(Math.abs(dock.y-(head.y+head.height)),'the dock starts under the chat\'s head').toBeLessThanOrEqual(1);
   // The strip's own menu lies over the dock: a press on its last item is that item's.
   await strip.getByRole('button',{name:'More for open tabs'}).click(); await page.getByRole('menuitem',{name:'Copy link'}).click({trial:true,timeout:5000}); await walk("the strip's menu over Lead's dock");
   expect(errors).toEqual([]);
   expectNoFaults(found,`Administrator at ${size.width}`);
  } finally { await close(); }
 });
}
