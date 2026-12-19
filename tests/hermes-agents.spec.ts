import { test, expect, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';

// The Company's Agents on the bundled Hermes, the only Hermes (#342): the main Agent is the Company's own and cannot be
// moved or removed (#1096); an Owner removes another Agent. Nobody attaches an Agent or connects a Hermes by hand.
const company='10000000-0000-0000-0000-000000000001';
const other='10000000-0000-0000-0000-000000000002';
const owner='20000000-0000-0000-0000-000000000001';
const endpoint='/api/hermes-agents';
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
// Omar is the Owner of all three seeded companies, so he manages their agents with no extra step.
async function ownerSignIn(page:Page) {
 query(`update public.people set language='en' where id='${owner}'`);
 await signIn(page,'omar@example.com','/c/rs-learning/agents');
}
// Agents as the worker leaves them: the main one on the Company's own profile, every other on its own `ag-` profile
// with the record the profile guard reads.
function agents(...rows:{company:string,name:string,main?:boolean}[]) {
 const made=rows.map(row=>({...row,id:randomUUID()}));
 const profile=(row:{id:string,company:string,main?:boolean})=>row.main===true?`co-${row.company.replaceAll('-','')}`:`ag-${row.id.replaceAll('-','')}`;
 const records=made.filter(row=>row.main!==true).map(row=>`('${row.id}','${row.company}')`).join(',');
 query(`do $$ begin
  ${records?`insert into public.agent_profiles(agent_id,company_id) values ${records};`:''}
  insert into public.hermes_agents(id,company_id,name,is_default,profile) values ${made.map(row=>`('${row.id}','${row.company}','${row.name}',${row.main===true},'${profile(row)}')`).join(',')};
 end $$;`);
 return made;
}
const cleanup=(rows:{id:string}[])=>query(`delete from public.hermes_agents where id in (${rows.map(row=>`'${row.id}'`).join(',')})`);
// The Company's Engine: removing an Agent asks it to delete the Agent's profile first (#1099). It holds none of these
// Agents' profiles unless a test gives it one, and answers that it has none, so the removal goes on.
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{ fake=await laneHermes(); });
test.afterEach(async()=>{ await fake?.close(); });

test('the main Agent is the Company’s own and is refused; an Owner removes another one',async({page})=>{
 const made=agents({company,name:'Mona',main:true},{company,name:'Nour'});
 const [mona,nour]=made;
 const post=(body:object)=>page.request.post(endpoint,{data:{company,...body}});
 try {
  await ownerSignIn(page);
  // The Agents place (#3707) lists both, the Company's own marked Main, with no way to attach an Agent or make another main.
  const list=page.getByRole('main').getByRole('list',{name:'Agents'});
  await expect(list.getByRole('link',{name:/^Mona/})).toContainText('Main');
  await expect(list.getByRole('link',{name:/^Nour/})).not.toContainText('Main');
  await expect(page.getByRole('button',{name:'Attach agent',exact:true})).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Make default',exact:true})).toHaveCount(0);
  expect((await post({intent:'attach',name:'Pasted',speciality:'Writing'})).status()).toBe(400);
  // The main Agent's page says why it cannot be removed, and offers no Delete.
  await page.goto(`/c/rs-learning/agents/${mona.id}/settings`);
  await page.locator('#set-g-advanced').click();
  await expect(page.getByText('The main agent is the company’s own agent. It can’t be removed.',{exact:true})).toBeVisible();
  await expect(page.locator('#danger-delete')).toHaveCount(0);
  const mainRefused=await post({agent:mona.id});
  expect(mainRefused.status()).toBe(409); expect((await mainRefused.json()).error).toBe('hermesMainAgent');
  // An old page's "Make it main" is refused too, and never removes the Agent it names.
  expect((await post({intent:'default',agent:mona.id})).status()).toBe(409);
  // Another Agent is removed, for good, once its name is typed again in the confirmation that names what goes (#1099):
  // its profile goes in the Engine first, and the page goes back to the Agents place.
  const nourProfile=`ag-${nour.id.replaceAll('-','')}`;
  fake.settings.profiles.set(nourProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  await page.goto(`/c/rs-learning/agents/${nour.id}/settings`);
  await page.locator('#set-g-advanced').click();
  await page.getByRole('button',{name:'Delete',exact:true}).click();
  const confirm=page.getByRole('group',{name:'Delete Nour'});
  await expect(confirm).toContainText('This deletes Nour for good: its memory, Skills, Routines and keys in the Engine, and every chat with it. The activity log and tasks keep its name and face.');
  const go=confirm.getByRole('button',{name:'Delete for good'});
  await expect(go).toBeDisabled();
  await confirm.getByLabel('Type Nour to confirm').fill('Nour');
  await go.click();
  await expect(page).toHaveURL('/c/rs-learning/agents');
  await expect(list.getByRole('link',{name:/^Nour/})).toHaveCount(0);
  expect(fake.settings.profiles.has(nourProfile)).toBe(false);
  await expect(list.getByRole('link',{name:/^Mona/})).toContainText('Main');
  // The removal is in the company log, with no successor named.
  expect(JSON.parse(query(`select actor_id,details ? 'replacement_id' as replaced from public.company_log where agent_id='${nour.id}' and action='agent_removed'`))).toEqual([{actor_id:owner,replaced:false}]);
  expect(JSON.parse(query(`select is_default from public.hermes_agents where id='${mona.id}'`))).toEqual([{is_default:true}]);
 } finally { cleanup(made); }
});

test('integration: concurrent removals serialize, and the Company’s own Agent stays main',async({page})=>{
 const made=agents({company,name:'Lead',main:true},{company,name:'Agent 1'},{company,name:'Agent 2'});
 const post=(body:object)=>page.request.post(endpoint,{data:{company,...body}});
 try {
  await ownerSignIn(page);
  const removed=await Promise.all(made.filter(agent=>!agent.main).map(agent=>post({agent:agent.id})));
  expect(removed.map(response=>response.status())).toEqual([200,200]);
  const listed=(await (await page.request.get(`${endpoint}?company=${company}`)).json()).agents;
  expect(listed.filter((agent:{is_default:boolean})=>agent.is_default)).toHaveLength(1);
  expect(listed.find((agent:{is_default:boolean})=>agent.is_default).name).toBe('Lead');
 } finally { cleanup(made); }
});

test('isolation: every company role sees only its own agents; only an Owner changes assignments, and never another company\'s',async({browser})=>{
 test.setTimeout(120000);
 const made=agents({company,name:'RS agent',main:true},{company:other,name:'Other company agent',main:true},{company,name:'RS extra'});
 // The Owner comes last, so the roles before it see the seeded assignment unchanged.
 const roles=[['manager@example.com','20000000-0000-0000-0000-000000000002','manager'],['agent1@example.com','30000000-0000-0000-0000-000000000001','contributor'],['reviewer@example.com','20000000-0000-0000-0000-000000000003','contributor'],['viewer@example.com','20000000-0000-0000-0000-000000000004','viewer'],['manager@example.com','20000000-0000-0000-0000-000000000002','owner']];
 try {
  for(const [email,person,role] of roles) {
   query(`update public.members set role='${role}' where company_id='${company}' and person_id='${person}'`);
   const context=await browser.newContext(); const page=await context.newPage();
   try {
    await signIn(page,email,'/c/rs-learning/agents');
    const list=page.getByRole('main').getByRole('list',{name:'Agents'});
    await expect(list.getByRole('link',{name:/^RS agent/})).toBeVisible(); await expect(list.getByText('Other company agent')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Attach agent',exact:true})).toHaveCount(0);
    const own=await page.request.get(`${endpoint}?company=${company}`); expect(own.status()).toBe(200);
    const agent=(await own.json()).agents.find((row:{name:string})=>row.name==='RS agent'); expect(agent).toBeTruthy();
    expect((await page.request.get(`${endpoint}?company=${other}`)).status()).toBe(404);
    expect((await page.request.post(endpoint,{data:{company:other,agent:agent.id}})).status()).toBe(404);
    const refused=await page.request.post(endpoint,{data:{company,agent:agent.id}});
    if(role==='owner') {
     // The Company's own Agent is refused to its Owner too, and nothing is logged.
     expect(refused.status()).toBe(409); expect((await refused.json()).error).toBe('hermesMainAgent');
    } else {
     expect(refused.status()).toBe(403); expect((await refused.json()).error).toBe('hermesNotAllowed');
    }
    // An Owner the seed did not make still removes another Agent, and the log names them; every other Role is refused.
    const extra=await page.request.post(endpoint,{data:{company,agent:made[2].id}});
    if(role==='owner') {
     expect(extra.status()).toBe(200);
     expect(JSON.parse(query(`select actor_id from public.company_log where action='agent_removed' and agent_id='${made[2].id}'`))).toEqual([{actor_id:person}]);
    } else {
     expect(extra.status()).toBe(403); expect((await extra.json()).error).toBe('hermesNotAllowed');
     expect(JSON.parse(query(`select name from public.hermes_agents where id='${made[2].id}'`))).toEqual([{name:'RS extra'}]);
    }
    expect(JSON.parse(query(`select name,is_default from public.hermes_agents where id='${made[0].id}'`))).toEqual([{name:'RS agent',is_default:true}]);
   } finally { await context.close(); }
  }
 } finally {
  cleanup(made);
  query(`update public.members set role='manager' where company_id='${company}' and person_id='20000000-0000-0000-0000-000000000002'`);
 }
});
