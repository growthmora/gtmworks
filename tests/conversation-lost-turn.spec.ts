import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1407: the Engine restarts while the Agent works on a person's message. The pinned release keeps that turn lost
// (`unknown`) and every message sent after it waiting behind it until someone discards it
// (docs/engine-probes/lost-turn.md); the fake Engine plays it so (tests/fake-hermes.mjs, `restart`). The Conversation says
// so, with Discard, never "No reply"; Discard sends the Engine's own acknowledgement, and the messages behind it are
// answered. gtmworks stores nothing of it.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const list=(sql:string)=>{ const read=JSON.parse(query(sql)) as Record<string,unknown>[]|{rows:Record<string,unknown>[]}; return Array.isArray(read)?read:read.rows; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead','General',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{
 fake.settings.liveHold=false; fake.settings.livePace=10; fake.settings.liveSteps=()=>[];
 fake.settings.questions=()=>[]; fake.settings.reply=(input:string)=>`Reply to: ${input}`;
 for(const run of fake.settings.runs) if(!run.released&&!run.lost) fake.settings.release(run.id);
});

const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const openConversation=async(page:Page,messages:Record<string,unknown>[]=[])=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.locator('[data-usage]')).toBeVisible({timeout:20000});
 return {conversation,session};
};
const lostLine=(page:Page)=>page.locator('[data-outcome=lost]');

test('a reply lost in an Engine restart says so with Discard, also after a reload, and Discard answers the message sent after it',async({page})=>{
 test.setTimeout(180000);
 const {conversation}=await openConversation(page);
 fake.settings.liveHold=true;
 // The lost turn made a step before the restart cut it.
 fake.settings.liveSteps=input=>input==='Make the Lead Sorter'?[{tool:'web_search',preview:'lead sorting'}]:[];
 await send(page,'Make the Lead Sorter');
 await expect.poll(()=>fake.settings.runs.find(run=>run.input==='Make the Lead Sorter')?.turnStarted,{timeout:20000}).toBe(true);
 const lost=fake.settings.runs.find(run=>run.input==='Make the Lead Sorter')!;
 fake.settings.restart();
 fake.settings.liveHold=false;
 const line=lostLine(page);
 await expect(line).toHaveText(/Lead lost this reply when the Engine restarted/,{timeout:30000});
 await expect(page.locator('[data-outcome=no-reply]')).toHaveCount(0);
 // A message sent now waits behind the lost turn, as the Engine keeps it: drawn as sent, with no reply and no "No reply".
 await send(page,'Are you there?');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Are you there?'})).toHaveCount(1);
 // The row still holds the lost turn and the message behind it: the Engine runs that message once the turn is discarded.
 await expect.poll(()=>fake.settings.runs.at(-1)?.input,{timeout:20000}).toBe('Are you there?');
 await expect.poll(()=>list(`select open_runs from public.conversations where id='${conversation}'`)[0].open_runs,{timeout:20000}).toEqual([lost.id,fake.settings.runs.at(-1)!.id]);
 await expect(line).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]')).toHaveCount(0);
 await expect(page.locator('[data-outcome=no-reply]')).toHaveCount(0);
 await page.reload();
 await expect(lostLine(page)).toBeVisible({timeout:30000});
 await expect(page.locator('[data-outcome=no-reply]')).toHaveCount(0);
 await lostLine(page).getByRole('button',{name:'Discard'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Are you there\?/,{timeout:30000});
 await expect(lostLine(page)).toHaveCount(0);
 expect(fake.settings.unknownResolutions.map(each=>[each.run,JSON.parse(each.body)]),'the Engine\'s own acknowledgement, naming the lost turn').toEqual([[lost.id,{admission_id:`adm${lost.id.slice(-12)}`,execution_generation:1}]]);
 // The session closes the discarded turn with the Engine's own row: drawn as a turn cut off, with its step (#1408), never as stopped.
 await expect(page.locator('[data-outcome=cut]')).toContainText('Cut off. Lead was cut off before replying');
 await expect(page.locator('[data-outcome=stopped]')).toHaveCount(0);
 await expect.poll(()=>list(`select open_runs from public.conversations where id='${conversation}'`)[0].open_runs,{timeout:20000}).toEqual([]);
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Are you there\?/,{timeout:30000});
 await expect(page.locator('[data-outcome=cut]')).toBeVisible();
 await expect(lostLine(page)).toHaveCount(0);
});

test('a lost turn the Conversation already let go of is found by Try again, and Discard answers it',async({page})=>{
 test.setTimeout(180000);
 // As on the Conversations the report found (#1407): the lost turn is the session's last message, and the row holds no Run.
 const {conversation,session}=await openConversation(page);
 fake.settings.liveHold=true;
 await send(page,'Make the Monthly Recap');
 await expect.poll(()=>fake.settings.runs.find(run=>run.input==='Make the Monthly Recap')?.turnStarted,{timeout:20000}).toBe(true);
 fake.settings.restart();
 fake.settings.liveHold=false;
 await page.goto('about:blank');
 query(`update public.conversations set open_runs='{}',unseen_run=null where id='${conversation}'`);
 expect(fake.settings.sessions.get(session)?.messages.at(-1)?.content).toBe('Make the Monthly Recap');
 await page.goto(`/c/rs-learning/conversations/${conversation}`);
 const none=page.locator('[data-outcome=no-reply]');
 await expect(none).toHaveText(/No reply/,{timeout:30000});
 await none.getByRole('button',{name:'Try again'}).click();
 const line=lostLine(page);
 await expect(line).toBeVisible({timeout:30000});
 await expect(none).toHaveCount(0);
 await line.getByRole('button',{name:'Discard'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Make the Monthly Recap/,{timeout:30000});
 await expect(line).toHaveCount(0);
 await expect(none).toHaveCount(0);
});

test('a message behind the lost turn that asks a question once discarded shows its card, also after a reload, and its answer reaches it',async({page})=>{
 test.setTimeout(180000);
 const {conversation}=await openConversation(page);
 fake.settings.liveHold=true;
 await send(page,'Make the Weekly Digest');
 await expect.poll(()=>fake.settings.runs.find(run=>run.input==='Make the Weekly Digest')?.turnStarted,{timeout:20000}).toBe(true);
 fake.settings.restart();
 fake.settings.liveHold=false;
 await expect(lostLine(page)).toBeVisible({timeout:30000});
 fake.settings.questions=input=>input.includes('city')?[{question:'Which city?',choices:['Cairo','Giza']}]:[];
 fake.settings.reply=(input,answers)=>`${input}: ${answers.join(', ')}`;
 await send(page,'Pick a city');
 await expect.poll(()=>fake.settings.runs.at(-1)?.input,{timeout:20000}).toBe('Pick a city');
 const behind=fake.settings.runs.at(-1)!.id;
 await lostLine(page).getByRole('button',{name:'Discard'}).click();
 // The Run behind it now runs, followed by its record: the question it asks is drawn as its card.
 const card=page.getByRole('group',{name:'Which city?'});
 await expect(card).toBeVisible({timeout:30000});
 // Leaving while it waits ends nothing: the row keeps the Run, and the card is there again on coming back.
 await page.reload();
 await expect(card).toBeVisible({timeout:30000});
 expect(list(`select open_runs from public.conversations where id='${conversation}'`)[0].open_runs).toContain(behind);
 await card.getByRole('button',{name:/Giza/}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Pick a city: Giza/,{timeout:30000});
 await expect.poll(()=>list(`select open_runs from public.conversations where id='${conversation}'`)[0].open_runs,{timeout:20000}).toEqual([]);
});
