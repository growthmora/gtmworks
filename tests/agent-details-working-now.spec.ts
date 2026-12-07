import { test, expect, freshSeed, laneRowsAsync, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1606: an Agent's details beside or over a Conversation say "Working now" in Activity only while the Agent works, as
// their head does: once the Run ends and the head turns Idle, the row leaves with no reload. A Turn of the fake Engine
// holds on `DELAY` until the test releases it, so no step here waits a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type LiveChat={stored:string,live:string,running:boolean};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored);
// Read without blocking the worker: the fake Engine answers from this process (#1404).
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const fresh=()=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const details=(page:Page)=>page.getByRole('complementary',{name:'Details: Ads',exact:true});
const now=(page:Page)=>details(page).locator('.dp-now');
// A Turn that holds until the test lets it go.
const holding=async(page:Page,conversation:string)=>{
 await expect(box(page)).toBeVisible({timeout:20000});
 await box(page).fill('DELAY 60\nREPLY done');
 await box(page).press('Enter');
 let stored='';
 await expect.poll(async()=>{ try { stored=await storedOf(conversation); return liveOf(stored)?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 return stored;
};
const ends=async(page:Page,stored:string)=>{
 fake.settings.chat.release(liveOf(stored)!.live);
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('done',{timeout:20000});
};

test('beside a Conversation, "Working now" shows with the working dot while the Run is open and leaves when the head turns Idle, with no reload',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(details(page)).toBeVisible({timeout:20000});
 await expect(details(page).locator('.dp-id__state')).toHaveText('· Idle');
 await expect(now(page)).toHaveCount(0);
 const stored=await holding(page,conversation);
 await expect(details(page).locator('.dp-id__state')).toHaveText('· Working',{timeout:20000});
 await expect(now(page).locator('.panel-row__t')).toHaveText('Working now');
 await expect(now(page).locator('.dot')).toHaveClass(/\bdot--working\b/);
 const loads=[] as string[];
 page.on('load',()=>loads.push(page.url()));
 await ends(page,stored);
 await expect(details(page).locator('.dp-id__state')).toHaveText('· Idle',{timeout:20000});
 await expect(now(page)).toHaveCount(0);
 expect(loads,'no reload').toEqual([]);
});

test('at 390 wide, details opened during a Run and left open show no "Working now" once the Run ended',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 const stored=await holding(page,conversation);
 await page.locator('#btn-details').click();
 await expect(details(page)).toBeVisible();
 await expect(details(page).locator('.dp-id__state')).toHaveText('· Working',{timeout:20000});
 await expect(now(page).locator('.panel-row__t')).toHaveText('Working now');
 await expect(now(page).locator('.dot')).toHaveClass(/\bdot--working\b/);
 // The reply arrives under the details, which stay open over the chat.
 fake.settings.chat.release(liveOf(stored)!.live);
 await expect(details(page).locator('.dp-id__state')).toHaveText('· Idle',{timeout:20000});
 await expect(details(page)).toBeVisible();
 await expect(now(page)).toHaveCount(0);
});
