import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn, openNavigation } from './sign-in';
import { hydrated } from './hydrated';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import { appByKey, appConfig } from '../lib/app-catalogue.mjs';
import { appOrigin } from './lane.mjs';

// #885 (spec #865): an Owner asks the main Agent for a new Agent in a Conversation and gets it. gtmworks marks the
// Conversation's session as an Owner's for the main Agent's plugin before its Turn starts; the main Agent calls the
// plugin's tool, which makes the Agent's profile in the Engine (since #1511 a Turn on the Engine's chat socket, whose fake
// model calls it as the message's `CALL` line says, tests/fake-hermes-socket.mjs); gtmworks sees the call end in the
// Turn's events, reads the Engine's profiles and adds the Agent it lacks,
// and the page draws it in the sidebar and the Agents list with no reload. The new Agent answers its first message, the
// Activity log names the Owner, and it is shown to Members by the rule that picks their Agents.
// #886: everyone else is refused. A Manager's and a Contributor's ask makes nothing and waits on nobody, and the main
// Agent says only an Administrator makes Agents (the fake's main Agent says what the tool answered, as the real one is
// told to); an Owner whose Role is changed in Settings is refused on their next ask in the same Conversation; a name
// already taken and an Engine that cannot make the profile are refused with their reason.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const read=JSON.parse(query(sql)) as Record<string,unknown>[]|{rows:Record<string,unknown>[]}; return Array.isArray(read)?read:read.rows; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const space=`cs-${company.replaceAll('-','')}`;
const lead=randomUUID();
const faye=randomUUID();
const fallback={provider:'anthropic',model:'claude-sonnet-4-6'};
const asked={name:'SEO',speciality:'Writes the blog for search.',instructions:'You write RS Learning\'s blog for search.'};
let fake:Awaited<ReturnType<typeof laneHermes>>;
const idOf=(made:string)=>made.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The main Agent's profile holds a Fallback model, which an Agent it makes starts with (#937).
 fake.settings.profiles.set(profile,{soul:'Lead the team.',provider:'auto',model:'',key:fake.settings.key,config:{...profileConfig(profile),fallback_providers:[fallback]},credentials:{}});
 // The main Agent's profile holds gtmworks's plugin, loaded (the worker places it on a self-hosted install, #884).
 fake.settings.fileBytes.set(`/opt/data/profiles/${profile}/plugins/gtmworks/dashboard/plugin_api.py`,{body:Buffer.from('# plugin route\n')});
 fake.settings.pluginsLoaded.set(profile,'gtmworks plugin.');
 // The Company's shared space, which the worker makes and records before the Company's profile (lib/company-profiles.mjs):
 // the Providers' access is read through it, and an Owner's model choices are unread without it (#2965).
 fake.settings.profiles.set(space,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id in ('${omar}','${manager}','${contributor}')`);
 query(`do $$ begin
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills') on conflict do nothing;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),
   ('${faye}','${company}','${randomUUID()}','Faye',false,'${profile}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// An Enter before React hydrated the server-drawn box sends nothing and leaves the words in it (#1077): the press waits
// until the box has its handlers.
const send=async(page:Page,text:string)=>{
 const box=page.getByLabel('Message',{exact:true});
 await hydrated(box);
 await box.fill(text); await box.press('Enter');
};
// The person's ask with the fake model's call of the plugin's make tool for the Agent it names (#1511).
const ads={name:'Ads',speciality:'Runs the ads.',instructions:'You run the ads.'};
const make=(words:string,agent:{name:string,speciality:string,instructions:string})=>`${words}\nCALL gtmworks_make_agent ${JSON.stringify(agent)}`;
const tile=(page:Page,name:string)=>page.locator('.sidebar .agent-tile:not(.agent-tile--new)').filter({hasText:name});
let made='', conversation='';

test('an Owner\'s ask makes an Agent that appears in the sidebar and the Agents list with its Look, with no reload, and answers its first message',async({page})=>{
 test.setTimeout(180000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await send(page,make('Make me an agent for the blog',asked));
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 // A mark on the page's own window, which a reload would take away.
 await page.evaluate(()=>{ (window as unknown as {kept?:boolean}).kept=true; });
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Make me an agent for the blog',{timeout:30000});
 expect(fake.settings.agentsMade).toHaveLength(1);
 made=fake.settings.agentsMade[0];
 conversation=page.url();
 const agent=idOf(made);
 // #1548: its card says who sees it, read from the database when it is drawn: nobody but the Administrators yet.
 const card=page.getByRole('group',{name:'Agent made: SEO'});
 await expect(card.locator('.ac-seen')).toHaveText(/^Who sees itAdministrators onlyChoose$/);
 // The Engine made it with the instructions it was given.
 expect(fake.settings.profiles.get(made)?.soul).toBe(asked.instructions);
 await openNavigation(page);
 await expect(tile(page,'SEO')).toHaveAccessibleName(/^Team chat with SEO · (New · )?Writes the blog for search\. · /);
 await expect(page.locator(`.sidebar .agent-tile[data-agent="${agent}"] .face`)).toBeVisible();
 expect(await page.evaluate(()=>(window as unknown as {kept?:boolean}).kept),'the page was never loaded again').toBe(true);
 expect(rows(`select row(a.name,a.requested_by,(select count(*) from public.agent_looks l where l.agent_id=a.id))::text as made from public.hermes_agents a where a.id='${agent}'`)[0]?.made)
  .toBe(`(SEO,${omar},1)`);

 await page.goto('/c/rs-learning/settings?section=agents');
 await expect(page.locator(`#sov-ag-${agent}`)).toContainText('SEO');
 // #937: it starts with the main Agent's Fallback model, which its page shows as its profile holds it, by the model's
 // own name, never the Engine's provider/model id (#2700).
 expect(fake.settings.profiles.get(made)?.config?.fallback_providers).toEqual([fallback]);
 await page.goto(`/c/rs-learning/settings?section=agents&agent=${agent}`);
 await expect(page.locator('#set-fallback-val')).toHaveText(fallback.model,{timeout:30000});

 // The new Agent answers at once.
 await page.goto(`/c/rs-learning/chat/${agent}`);
 await send(page,'Hello SEO');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Hello SEO',{timeout:30000});
 // Its Turn ran on its own profile (#1511).
 expect(fake.settings.chat.prompts.at(-1)).toBe('Hello SEO');
 expect([...fake.settings.chat.live.values()].filter(chat=>chat.prompt==='Hello SEO').map(chat=>chat.profile)).toEqual([made]);
});

test('the Activity log says the Owner made the Agent through the main Agent',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/log');
 await expect(page.locator('.log-page')).toContainText('made the agent through the main agent');
 expect(rows(`select row(actor_id,action)::text as line from public.company_log where agent_id='${idOf(made)}'`).map(row=>row.line)).toEqual([`(${omar},agent_made_by_main)`]);
});

test('only the Owner\'s Conversation with the main Agent may make an Agent, and another Agent\'s ask makes nothing',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${faye}`);
 // Faye runs on the main Agent's profile here, so her Turn is offered the tool too, and it refuses her session: the mark
 // names App sign-ins for an Owner's Conversation with any Agent, and making an Agent for the main Agent's alone (#1133).
 await send(page,make('Make me an agent for the blog posts',asked));
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Make me an agent for the blog posts',{timeout:30000});
 // This profile's Conversations: Lead's, and Faye's (the Agent the first test asked for runs on a profile of its own).
 const sessions=rows(`select person_id,agent_id,hermes_session_id from public.conversations where company_id='${company}' and hermes_session_id is not null`)
  .filter(row=>row.agent_id===lead||row.agent_id===faye);
 const marks=[...(fake.settings.ownerSessions.get(profile)??new Map())];
 expect(marks.filter(([,mark])=>mark.tools?.includes('make')).map(([session])=>session).sort())
  .toEqual(sessions.filter(row=>row.agent_id===lead).map(row=>row.hermes_session_id).sort());
 expect(marks.filter(([,mark])=>mark.tools?.includes('connections')).map(([session])=>session).sort())
  .toEqual(sessions.map(row=>row.hermes_session_id).sort());
 expect(fake.settings.agentsMade,'nothing more was made').toHaveLength(1);
});

// #1548: the Administrator chooses on the made card itself, with the switch Settings › Members draws, and its line goes in
// the Activity log as that page's does; the Contributor chosen then has the Agent in their sidebar.
test('the Administrator chooses a Contributor on the made card, which then counts them, and the Agent is in the Contributor\'s sidebar',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',new URL(conversation).pathname);
 const card=page.getByRole('group',{name:'Agent made: SEO'});
 await expect(card.getByText('Administrators only')).toBeVisible({timeout:30000});
 const choose=card.getByRole('button',{name:'Choose who sees SEO'});
 await hydrated(choose);
 await choose.click();
 await card.getByRole('switch',{name:'مراجع · SEO'}).click();
 await expect(card.getByRole('switch',{name:'مراجع · SEO'})).toHaveAttribute('aria-checked','true');
 await expect(card.getByText('Administrators and 1 Member')).toBeVisible();
 expect(rows(`select count(*)::int as n from public.member_agent_access where person_id='${contributor}' and agent_id='${idOf(made)}'`)[0]?.n).toBe(1);
 expect(rows(`select row(actor_id,person_id,action,after_data->>'agent_name')::text as line from public.member_audit where agent_id='${idOf(made)}'`).map(row=>row.line))
  .toEqual([`(${omar},${contributor},SHOW_AGENT,SEO)`]);
 // Drawn again, the card reads the row the switch wrote.
 await page.reload();
 await expect(page.getByRole('group',{name:'Agent made: SEO'}).getByText('Administrators and 1 Member')).toBeVisible({timeout:30000});
 const other=await browser.newPage();
 await signIn(other,'reviewer@example.com','/c/rs-learning/home');
 await openNavigation(other);
 await expect(tile(other,'SEO')).toBeVisible();
 await other.close();
});

test('the new Agent is shown to a Member only once it is picked for them, as any Agent is',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/home');
 await openNavigation(page);
 await expect(tile(page,'Lead')).toBeVisible();
 await expect(tile(page,'SEO')).toHaveCount(0);
 query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${idOf(made)}')`);
 await page.reload();
 await openNavigation(page);
 await expect(tile(page,'SEO')).toBeVisible();
});

const lastReply=(page:Page)=>page.locator('.msg[data-author=agent]').last();
const waiting=()=>Number(rows(`select count(*)::int as n from public.waiting_items where company_id='${company}'`)[0]?.n);
// The fake's main Agent says what the make tool answered in its Turn (#1511).
const sayTheTool=()=>{ fake.settings.chat.replyFrom=(reply:string,answers:{success?:boolean,name?:string,error?:string}[])=>answers.map(answer=>answer?.success?`I made ${answer.name}.`:answer?.error??'').join(' ').trim()||reply; };

test('a Manager\'s and a Contributor\'s ask makes no Agent and waits on nobody, and the main Agent says only an Administrator makes Agents',async({page})=>{
 test.setTimeout(120000);
 sayTheTool();
 const before=waiting();
 for(const email of ['manager@example.com','reviewer@example.com']) {
  await signIn(page,email,`/c/rs-learning/chat/${lead}`);
  await send(page,make('Make me an agent for the ads',ads));
  await expect(lastReply(page)).toContainText('Only an Administrator of this Company can make an Agent. Ask an Administrator to make it.',{timeout:30000});
  await page.context().clearCookies();
 }
 expect(fake.settings.agentsMade,'nothing more was made').toHaveLength(1);
 expect(waiting(),'no row in anyone\'s Waiting on you').toBe(before);
 const theirs=rows(`select hermes_session_id from public.conversations where company_id='${company}' and person_id in ('${manager}','${contributor}') and hermes_session_id is not null`).map(row=>row.hermes_session_id);
 expect(theirs).toHaveLength(2);
 for(const session of theirs) expect([...(fake.settings.ownerSessions.get(profile)?.keys()??[])]).not.toContain(session);
});

test('a name already taken and an Engine that cannot make the profile are refused with their reason, and no Agent appears',async({page})=>{
 test.setTimeout(120000);
 sayTheTool();
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await send(page,make('Make me an agent for the blog',asked));
 await expect(lastReply(page)).toContainText('An Agent named SEO already exists. Choose another name.',{timeout:30000});
 fake.settings.agentMakeFails='OSError: No space left on device';
 try {
  await send(page,make('Make me an agent for the ads',ads));
  await expect(lastReply(page)).toContainText('The Engine could not make the Agent: OSError: No space left on device.',{timeout:30000});
 } finally { fake.settings.agentMakeFails=null; }
 expect(fake.settings.agentsMade,'nothing more was made').toHaveLength(1);
 await openNavigation(page);
 await expect(tile(page,'Ads')).toHaveCount(0);
});

test('an Owner whose Role is changed is refused on their next ask in the same Conversation',async({page,browser})=>{
 test.setTimeout(180000);
 sayTheTool();
 query(`update public.members set role='owner' where company_id='${company}' and person_id='${manager}'`);
 // The Manager, an Owner now, talks to the main Agent: the Turn's session is marked as theirs.
 await signIn(page,'manager@example.com',`/c/rs-learning/chat/${lead}`);
 await send(page,'Hello Lead');
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 await expect(lastReply(page)).toContainText('Reply to: Hello Lead',{timeout:30000});
 const session=String(rows(`select hermes_session_id from public.conversations where id='${page.url().split('/').at(-1)}'`)[0]?.hermes_session_id);
 expect(fake.settings.ownerSessions.get(profile)?.get(session)?.person).toBe(manager);
 // Omar changes their Role in Settings, as an Owner does.
 const other=await browser.newContext(); const owner=await other.newPage();
 try {
  await signIn(owner,'omar@example.com','/c/rs-learning/settings?section=members');
  await owner.getByRole('combobox',{name:'Member role · مدير',exact:true}).selectOption('manager');
  await owner.getByRole('button',{name:'Save · مدير'}).click();
  await expect(owner.getByRole('dialog',{name:'Settings'}).getByRole('row').filter({has:owner.locator('.ta-name bdi',{hasText:/^مدير$/})}).locator('.ta-role')).toHaveText('Manager');
 } finally { await other.close(); }
 expect(fake.settings.ownerSessions.get(profile)?.has(session),'the mark was taken off').toBe(false);
 // Their next ask, in the same Conversation, is refused.
 await send(page,make('Make me an agent for the ads',ads));
 await expect(lastReply(page)).toContainText('Only an Administrator of this Company can make an Agent.',{timeout:30000});
 expect(fake.settings.agentsMade,'nothing more was made').toHaveLength(1);
});

// #2517: the person who asked is told which Apps the new Agent starts with (#1135 gives it the main Agent's, ADR 0020) and can
// take any one from that Agent alone, through the removal the App's page makes; the Activity log row names who pressed.
const installed=(key:string)=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',...appConfig(appByKey(key)!,`${appOrigin}/api/apps/callback/${key}`).mcp_servers[key]});
const appLines=()=>rows(`select row(actor_id,action,details->>'app')::text as line from public.company_log where company_id='${company}' and details->>'agent_name'='Reach' and action in ('app_connected','app_disconnected') order by id`).map(row=>row.line);
const reach={name:'Reach',speciality:'Runs the ads.',instructions:'You run the ads.'};
test('the card names the Apps the new Agent starts with and Undo takes one from that Agent alone, in English and Arabic',async({page})=>{
 test.setTimeout(240000);
 fake.settings.profiles.get(profile)!.config.mcp_servers={canva:installed('canva'),notion:installed('notion')};
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await send(page,make('Make me an agent for the ads',reach));
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 await expect(page.getByRole('group',{name:'Agent made: Reach'})).toBeVisible({timeout:30000});
 const reached=fake.settings.agentsMade.at(-1)!;
 expect(Object.keys(fake.settings.profiles.get(reached)?.config?.mcp_servers??{}).sort(),'it starts with the main Agent\'s Apps').toEqual(['canva','notion']);
 const card=page.getByRole('group',{name:'Agent made: Reach'});
 const listed=card.locator('.ac-apps__list li');
 await expect(card.getByText('Apps it starts with')).toBeVisible({timeout:30000});
 await expect(listed.locator('.ac-apps__name')).toHaveText(['Canva','Notion']);
 await expect(listed.locator('.ac-apps__state')).toHaveText(['Waits for a sign-in','Waits for a sign-in']);
 // Each App of the Agent's own shows the Agent on the App's page, and the log names the Owner for the give.
 await expect.poll(()=>appLines()).toEqual([`(${omar},app_connected,canva)`,`(${omar},app_connected,notion)`]);

 // Arabic, after a reload: the same card in the reference's words.
 query(`update public.people set language='ar' where id='${omar}'`);
 await page.reload();
 const arCard=page.getByRole('group',{name:'وكيل اتعمل: Reach'});
 await expect(arCard.getByText('التطبيقات اللي بيبدأ بيها')).toBeVisible({timeout:30000});
 await expect(arCard.locator('.ac-apps__state')).toHaveText(['مستني الدخول','مستني الدخول']);
 await expect(arCard.getByRole('button',{name:'شيل Canva من Reach'})).toHaveText('تراجع');
 query(`update public.people set language='en' where id='${omar}'`);
 await page.reload();

 // Undo takes Notion from Reach alone.
 const undo=card.getByRole('button',{name:'Take Notion away from Reach'});
 await hydrated(undo);
 await undo.click();
 await expect(listed.nth(1)).toContainText('Taken away');
 await expect(card.getByRole('button',{name:'Take Notion away from Reach'})).toHaveCount(0);
 expect(Object.keys(fake.settings.profiles.get(reached)?.config?.mcp_servers??{})).toEqual(['canva']);
 expect(Object.keys(fake.settings.profiles.get(profile)?.config?.mcp_servers??{}).sort(),'the main Agent keeps both').toEqual(['canva','notion']);
 expect(appLines()).toEqual([`(${omar},app_connected,canva)`,`(${omar},app_connected,notion)`,`(${omar},app_disconnected,notion)`]);
 // Drawn again, the card still reads it taken away, and Canva still offers its Undo.
 await page.reload();
 await expect(page.getByRole('group',{name:'Agent made: Reach'}).locator('.ac-apps__list li').nth(1)).toContainText('Taken away',{timeout:30000});
 await expect(page.getByRole('group',{name:'Agent made: Reach'}).getByRole('button',{name:'Take Canva away from Reach'})).toBeVisible();
 // Arabic presses Undo too: Canva goes from Reach alone, and both Apps then read taken away.
 query(`update public.people set language='ar' where id='${omar}'`);
 try {
  await page.reload();
  const arUndo=page.getByRole('group',{name:'وكيل اتعمل: Reach'}).getByRole('button',{name:'شيل Canva من Reach'});
  await hydrated(arUndo);
  await arUndo.click();
  await expect(page.getByRole('group',{name:'وكيل اتعمل: Reach'}).locator('.ac-apps__state')).toHaveText(['اتشال','اتشال']);
  expect(Object.keys(fake.settings.profiles.get(reached)?.config?.mcp_servers??{})).toEqual([]);
  expect(appLines().slice(-1)).toEqual([`(${omar},app_disconnected,canva)`]);
 } finally { query(`update public.people set language='en' where id='${omar}'`); }
 // The App's page: Reach is off under Notion's "Who uses it", the Agent's own row there.
 await page.goto('/c/rs-learning/settings?section=apps&app=notion');
 await expect(page.locator(`#app-ag-${idOf(reached)}`),'Reach is no longer one who uses Notion').toHaveAttribute('aria-checked','false',{timeout:30000});
});
