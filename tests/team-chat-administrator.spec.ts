import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { openNavigation, signIn } from './sign-in';
import { profileConfig } from '../lib/agent-toolsets.mjs';

// #4607 (ADR 0085): in the main Agent's Team chat, one session for everyone, a team tool works for the Administrator who wrote
// the message its Turn answers, and for nobody else. The fake Engine keeps each Run's author and finds its mark as the plugin
// does (tests/fake-hermes.mjs markOf); the plugin's own rule is tests/plugin-team-writers.test.mjs, and the pinned Engine's
// answers docs/engine-probes/team-chat-writer.md.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID(); const sami=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const runOf=(words:string)=>fake.settings.runs.find(run=>String(run.input).includes(words))!;
// The replies that say no, without the failed call's own words in its closed Step.
const refusals=(page:Page)=>page.locator('main .bubble--agent').filter({hasText:/^Only an Administrator of this Company can make an Agent\./});
const tile=(page:Page,name:string)=>page.locator('.sidebar .agent-tile').filter({hasText:name});

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'Lead the team.',provider:'auto',model:'',key:fake.settings.key,config:profileConfig(profile),credentials:{}});
 fake.settings.profiles.set(`ag-${sami.replaceAll('-','')}`,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.fileBytes.set(`/opt/data/profiles/${profile}/plugins/gtmworks/dashboard/plugin_api.py`,{body:Buffer.from('# plugin route\n')});
 fake.settings.pluginsLoaded.set(profile,'gtmworks plugin.');
 await giveSharedSpace(fake,company);
 await laneRunAsync(`update public.people set name=case id when '${omar}' then 'Omar' else 'Nour' end,language='en' where id in ('${omar}','${manager}')`);
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${sami}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),
   ('${sami}','${company}','${randomUUID()}','Sami',false,'ag-${sami.replaceAll('-','')}');
 end $$;`);
 fake.settings.livePace=10;
 // Every message that says "Make <name>" has the model call the make tool; the reply says what the tool answered.
 fake.settings.agentAsks=(input:string)=>{ const name=/Make (\w+)/.exec(input)?.[1]; return name?{name,speciality:`Looks after ${name}.`,instructions:`You look after ${name}.`}:null; };
 fake.settings.reply=(input:string,_answers:unknown,_choices:unknown,told:{success?:boolean,name?:string,error?:string}[])=>{ const answer=told?.at(-1); return !answer||typeof answer!=='object'?'Got it.':answer.success?`${answer.name} is on the team.`:String(answer.error); };
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.liveHold=false; for(const run of fake.settings.runs) if(!run.released) fake.settings.release(run.id); });

test('an Administrator asks in the Team chat for an Agent and gets it: it is in the sidebar with no reload, and the Activity log names them',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await page.evaluate(()=>{ (window as unknown as {kept?:boolean}).kept=true; });
 await send(page,'Make Blog please');
 await expect(page.locator('main')).toContainText('Blog is on the team.',{timeout:30000});
 await openNavigation(page);
 await expect(tile(page,'Blog')).toBeVisible({timeout:30000});
 expect(await page.evaluate(()=>(window as unknown as {kept?:boolean}).kept),'the page was never loaded again').toBe(true);
 expect((await laneRowsAsync(`select row(l.actor_id,l.action)::text as line from public.company_log l join public.hermes_agents a on a.id=l.agent_id where a.name='Blog'`)).map(row=>row.line)).toEqual([`(${omar},agent_made_by_main)`]);
 // The right is the message's: the chat's own session, which everyone writes in, is never marked.
 const run=runOf('Make Blog'); const marks=fake.settings.ownerSessions.get(profile)!;
 expect(run.author).toMatch(new RegExp(`^gtmworks:${omar}:[0-9a-f-]{36}$`));
 expect([...marks.keys()].filter(key=>key===run.session)).toEqual([]);
 expect(marks.get(`team-chat:${run.author!.split(':')[2]}`)?.person).toBe(omar);
});

// A chat's first message comes before the Engine has the chat, so its watch was refused and asks again seconds later; a page's own
// read may come late too. A Turn over by then is in no line of either.
for(const [late,name] of [['page','News'],['watch','Video']] as const)
 test(`an Agent made before the ${late} was watching the chat is in the sidebar all the same`,async({page})=>{
  test.setTimeout(120000);
  let over=()=>{}; const ended=new Promise<void>(resolve=>{ over=resolve; });
  if(late==='page') await page.route('**/api/team-chat-live?*',async route=>{ await ended; await route.continue().catch(()=>{}); });
  else fake.settings.earlierPlugin={revision:'0',lacks:['GET /team-chat-watch']};
  try {
   await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
   await send(page,`Make ${name} please`);
   await expect.poll(()=>runOf(`Make ${name}`)?.liveDone,{timeout:30000}).toBe(true);
  } finally { fake.settings.earlierPlugin=null; over(); }
  await openNavigation(page);
  await expect(tile(page,name)).toBeVisible({timeout:30000});
  expect((await laneRowsAsync(`select l.actor_id::text as who from public.company_log l join public.hermes_agents a on a.id=l.agent_id where a.name='${name}'`)).map(row=>row.who)).toEqual([omar]);
 });

test('a Member who asks in the same chat right after is refused with the reason, and one who asks while an Administrator\'s Turn runs is too',async({page,browser})=>{
 test.setTimeout(180000);
 await signIn(page,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Make Ads please');
 await expect(refusals(page)).toHaveCount(1,{timeout:30000});
 // A Manager's message may pause the Agents (#5938), and its mark opens no tool that makes one.
 const marks=[...fake.settings.ownerSessions.get(profile)!].map(([,mark])=>mark).filter(mark=>mark.person===manager);
 expect(marks.map(mark=>mark.tools),'a Manager\'s mark is for the Pause alone').toEqual([['connections','pause']]);
 expect(runOf('Make Ads').author).toMatch(new RegExp(`^gtmworks:${manager}:`));
 // The Administrator's Turn is held open; the Member's message waits behind it and then acts as its own writer.
 const owner=await browser.newPage();
 await signIn(owner,'omar@example.com',`/c/pq-learning/team/${lead}`);
 fake.settings.liveHold=true;
 await send(owner,'Make Mail please');
 await expect.poll(()=>Boolean(runOf('Make Mail'))).toBe(true);
 await send(page,'Make Shop please');
 await expect.poll(()=>Boolean(runOf('Make Shop'))).toBe(true);
 fake.settings.liveHold=false; for(const run of fake.settings.runs) if(!run.released) fake.settings.release(run.id);
 await expect(owner.locator('main')).toContainText('Mail is on the team.',{timeout:30000});
 await expect(refusals(page)).toHaveCount(2,{timeout:30000});
 expect([...fake.settings.profiles.values()].map(one=>one.display_name).filter(Boolean).sort()).toEqual(expect.arrayContaining(['Blog','Mail']));
 expect([...fake.settings.profiles.values()].map(one=>one.display_name)).not.toEqual(expect.arrayContaining(['Shop']));
 expect([...fake.settings.profiles.values()].map(one=>one.display_name)).not.toEqual(expect.arrayContaining(['Ads']));
 await owner.close();
});

test('another Agent\'s Team chat carries no right, and an Administrator whose Role was changed asks in vain',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${sami}`);
 await send(page,'Hello Sami');
 await expect.poll(()=>Boolean(runOf('Hello Sami'))).toBe(true);
 // It names its writer, for their whiteboards (#5051); no mark of an Administrator goes with it, which is what the right is.
 expect(runOf('Hello Sami').author).toMatch(/^gtmworks:20000000-0000-0000-0000-000000000001:/);
 expect(fake.settings.ownerSessions.get(`ag-${sami.replaceAll('-','')}`)?.size??0).toBe(0);
 // Their Role changed while their page stayed open: the database is asked at each message.
 await laneRunAsync(`update public.members set role='owner' where company_id='${company}' and person_id='${manager}'`);
 const chat=await browser.newPage(); await signIn(chat,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await laneRunAsync(`update public.members set role='manager' where company_id='${company}' and person_id='${manager}'`);
 await send(chat,'Make Late please');
 await expect(refusals(chat)).toHaveCount(3,{timeout:30000});
 expect([...fake.settings.profiles.values()].map(one=>one.display_name)).not.toEqual(expect.arrayContaining(['Late']));
 await chat.close();
});

// ADR 0086: the words on a button of an Agent's page are that Agent's, so a press asks for nothing in an Administrator's name.
test('an Administrator who presses a button on an Agent\'s page brings no right to the Turn it starts, and their own next message does',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const sent=await page.evaluate(async([company,agent,sendKey])=>(await fetch('/api/team-chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,message:'Make Press please',sendKey,pressed:'Plan'})})).status,[company,lead,randomUUID()]);
 expect(sent).toBeLessThan(300);
 await expect.poll(()=>runOf('Make Press')?.liveDone,{timeout:30000}).toBe(true);
 expect(runOf('Make Press').author,'it names no writer').toBeUndefined();
 expect(fake.settings.agentsMade.some(made=>fake.settings.profiles.get(made)?.display_name==='Press')).toBe(false);
 await expect(refusals(page).last()).toBeVisible({timeout:30000});
 await send(page,'Make Own please');
 await expect(page.locator('main')).toContainText('Own is on the team.',{timeout:30000});
});
