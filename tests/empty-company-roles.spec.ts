import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// A new Company with Lead alone, read by a Member who is no Administrator: what its empty pages tell them to do is
// something their Role can do. Only an Administrator adds an Agent (decision 0074, point 8), and a Viewer writes nothing.
const company='10000000-0000-0000-0000-000000000001';
const lead='e4690000-0000-0000-0000-000000000001';
const co=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await giveSharedSpace(fake,company,{env:{}});
 fake.settings.profiles.set(co,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},env:{}});
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','e4690000-0000-0000-0000-000000000011','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

for(const [who,may,board] of [
 ['manager@example.com',true,'No tasks yet. Ask Lead to put a job on the board: it shows up here.'],
 ['viewer@example.com',false,'No tasks yet from the Agents you see.'],
] as const) test(`${who.split('@')[0]} is told only what their Role can do on a new Company's empty chat and board`,async({page})=>{
 await signIn(page,who,'/c/pq-learning/chat');
 await expect(page.locator('[data-lead-line]')).toHaveText('I’m Lead. Need a new agent? Ask Omar.');
 await expect(page.getByLabel('Message',{exact:true})).toHaveCount(may?1:0);
 await page.goto('/c/pq-learning/work/kanban');
 await expect(page.locator('.board-bare')).toContainText(board);
 // The Agent's page: its Files say whose they are and where the reader's own are, and its Routines ask nothing of a Viewer.
 await page.goto(`/c/pq-learning/agents/${lead}/files`);
 if(may) await expect(page.getByText('Nothing here yet. Files Lead makes will show here.')).toBeVisible();
 else await expect(page.getByText('Managers and Administrators see Lead’s own files. The files of your chats and of the Company’s tasks are in the Library.')).toBeVisible();
 await page.goto(`/c/pq-learning/agents/${lead}/routines`);
 await expect(page.locator('#dp-routines .panel-empty')).toHaveText(may?'No routines yet. Write what you want repeated in the chat, and Lead sets it up on its own.':'No routines yet.');
});
