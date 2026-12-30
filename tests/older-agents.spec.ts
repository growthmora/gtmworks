import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { pluginRevision, releasePlugin } from '../lib/engine/plugin.mjs';

// #4491: a Company's Agents may still run the version before the pages. What needs the newer one says so in one line where
// it would be, and works by itself once they are updated, with no reload; what it does not need goes on as before. And who
// may do what stays as it was: each Role asks every route that goes through the plugin with this release's plugin, and
// again with an earlier one, and nothing that was refused is given.
const company='10000000-0000-0000-0000-000000000001', profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID(), agentProfile=`ag-${agent.replaceAll('-','')}`, slug='rs-learning';
const people={owner:'omar@example.com',manager:'manager@example.com',contributor:'reviewer@example.com',viewer:'viewer@example.com'} as const;
const line='This needs the newer version of your Company’s Agents. It works by itself once they are updated.';
let fake:Awaited<ReturnType<typeof laneHermes>>; let card='';
const earlier=(lacks:string[])=>{ fake.settings.earlierPlugin={revision:'0123456789ab',lacks}; };

test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPluginDescription=`gtmworks: this release's plugin. Revision ${pluginRevision(await releasePlugin())}.`;
 for(const name of [profile,agentProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 card=fake.settings.kanban.task({title:'Old title',body:'Old words',status:'todo'}).id;
 await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${agent}','${company}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${agent}','${company}','Scout',false,'${agentProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
});
test.afterEach(()=>{ fake.settings.earlierPlugin=null; });
test.afterAll(async()=>{ await fake?.close(); });

// Every route of the app that asks the plugin, as its page asks it. A change is one that is refused or answered the same
// each time, so a Role's two answers are of the same thing.
type Asked={name:string,method:'GET'|'POST'|'PATCH'|'DELETE'|'PUT',path:string,body?:object};
const of=(more:Record<string,string>={})=>new URLSearchParams({company,...more});
const asks=():Asked[]=>[
 {name:'quick commands',method:'GET',path:`/api/agent-quick-commands?${of({agent})}`},
 {name:'a quick command removed',method:'POST',path:'/api/agent-quick-commands',body:{company,agent,action:'remove',name:'none'}},
 {name:'webhooks',method:'GET',path:`/api/agent-webhooks?${of({agent})}`},
 {name:'a webhook deleted',method:'POST',path:'/api/agent-webhooks',body:{company,agent,action:'remove',name:'none'}},
 {name:'hub Skills',method:'GET',path:`/api/skill-hub?${of({check:'false'})}`},
 {name:'a hub Skill updated',method:'POST',path:'/api/skill-hub',body:{company,agent:'company',action:'update',name:'none'}},
 {name:'a file deleted',method:'DELETE',path:'/api/agent-files',body:{company,agent,root:'work',name:'none.txt'}},
 {name:'a Card edited',method:'PATCH',path:'/api/board/card/edit',body:{company,card,change:{title:'New title',was:'Another title'}}},
 {name:'spend',method:'GET',path:`/api/numbers/spend?${of()}`},{name:'sales',method:'GET',path:`/api/numbers/sales?${of()}`},
 {name:'campaigns',method:'GET',path:`/api/numbers/campaigns?${of()}`},{name:'charts',method:'GET',path:`/api/numbers/charts?${of({of:'spend'})}`},
 {name:'ad accounts',method:'GET',path:`/api/numbers/accounts?${of()}`},
 {name:'ad accounts picked',method:'POST',path:'/api/numbers/accounts',body:{company,accounts:['1'],was:[]}},
 {name:'analytics properties',method:'GET',path:`/api/numbers/property?${of()}`},
 {name:'an analytics property picked',method:'POST',path:'/api/numbers/property',body:{company,property:'1'}},
 {name:'the sales rule',method:'POST',path:'/api/numbers/sales',body:{company,sales:null,leads:null}},
 {name:'what a Routine may look at',method:'GET',path:`/api/agent-routines/looks?${of({agent,source:'odoo'})}`},
 {name:'the routines\' week',method:'GET',path:`/api/agent-routines?${of({week:'7'})}`},
 {name:'an Agent renamed',method:'POST',path:'/api/agent-page',body:{company,agent,changes:{name:'Scout'}}},
 {name:'an App with a command added',method:'POST',path:'/api/company-servers',body:{company,agent,action:'add',name:'Notes',kind:'command',command:'npx',args:['notes']}},
 {name:'the Agents\' version',method:'GET',path:`/api/agents-older?${of()}`},
];
const ask=async(page:Page,{method,path,body}:Asked)=>{
 // What each answers is what is compared, a failure included.
 const said=await page.request.fetch(path,{method,failOnStatusCode:false,...(body?{data:body,headers:{'Content-Type':'application/json'}}:{})});
 return {status:said.status(),body:await said.text()};
};
// A Role's refusal is the same answer, word for word; whatever else gave nothing (no such quick command) still gives nothing.
const refused=(status:number)=>[401,403].includes(status), given=(status:number)=>status<400;

for(const role of Object.keys(people) as (keyof typeof people)[]) {
 test(`the ${role} is given nothing more while the Agents run the version before`,async({page})=>{
  await signIn(page,people[role],`/c/${slug}/chat`);
  const now:Record<string,{status:number,body:string}>={};
  for(const one of asks()) now[one.name]=await ask(page,one);
  // Every route of the plugin is one the version before lacks.
  earlier(['/.*','/gtmworks/.*']);
  await expect.poll(async()=>JSON.parse((await ask(page,asks().at(-1)!)).body).older,{timeout:15000}).toBe(true);
  const kanban=JSON.stringify(fake.settings.kanban.tasks);
  for(const one of asks()) {
   const before=await ask(page,one);
   if(refused(now[one.name].status)) expect(before,`${one.name}: refused as before`).toEqual(now[one.name]);
   else { expect(before.status,`${one.name}: ${before.body}`).toBeLessThan(500); if(!given(now[one.name].status)) expect(given(before.status),`${one.name}: ${before.body}`).toBe(false); }
  }
  expect(JSON.stringify(fake.settings.kanban.tasks),'nothing is changed').toBe(kanban);
  // The Roles are told apart by the same walk, so equal answers are no empty proof.
  expect(now['a quick command removed'].status===403).toBe(role!=='owner');
  expect(now.spend.status===403).toBe(role==='contributor'||role==='viewer');
 });
}
test('a person who is not signed in, and one of no Company, are refused as before',async({page,browser})=>{
 earlier(['/.*','/gtmworks/.*']);
 for(const one of asks()) expect((await ask(page,one)).status,one.name).toBe(401);
 const [other]=await laneRowsAsync(`select id from public.companies where id<>'${company}' limit 1`);
 const context=await browser.newContext({baseURL:test.info().project.use.baseURL}); const viewer=await context.newPage();
 await signIn(viewer,people.viewer,`/c/${slug}/chat`);
 const said=await viewer.request.get(`/api/agents-older?company=${other[0]??randomUUID()}`);
 expect([403,404]).toContain(said.status());
 await context.close();
});

test('Numbers and an Agent\'s quick commands say it in one line, and work again with no reload',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 fake.settings.adAnswers={'/gtmworks/ad-spend':()=>({state:'pick'})};
 earlier(['POST /gtmworks/ad-spend','/quick-commands']);
 await signIn(page,people.owner,`/c/${slug}/numbers`);
 const spend=page.locator('[data-figure="spend"]');
 await expect(spend.getByRole('status')).toHaveText(line);
 await expect(spend.getByRole('alert')).toHaveCount(0);
 await expect(spend.getByRole('button',{name:'Try again'})).toHaveCount(0);
 // What the version before has goes on: sales are asked and answered as ever.
 await expect(page.locator('[data-figure="sales"]')).toContainText('No connected app reports this');
 await page.evaluate(()=>{ (window as unknown as {kept:boolean}).kept=true; });
 fake.settings.earlierPlugin=null;
 await expect(spend.getByRole('button',{name:'Choose ad accounts'})).toBeVisible({timeout:40000});
 await expect(spend.getByText(line)).toHaveCount(0);
 expect(await page.evaluate(()=>(window as unknown as {kept?:boolean}).kept),'the page was not loaded again').toBe(true);
});

test('a write the version before does not know changes nothing and says the line, which goes once they are updated',async({page})=>{
 earlier(['POST /card-edits']);
 await signIn(page,people.owner,`/c/${slug}/approvals?card=${encodeURIComponent(card)}`);
 await page.getByRole('button',{name:'Old title'}).click();
 const field=page.getByRole('textbox',{name:'Task title'}); await field.fill('New title'); await field.press('Enter');
 await expect(page.locator('#cw-title-err')).toHaveText(line);
 await expect(field).toHaveValue('New title');
 expect(fake.settings.kanban.tasks.find((task:{id:string})=>task.id===card)).toMatchObject({title:'Old title'});
 fake.settings.earlierPlugin=null;
 await expect(page.locator('#cw-title-err')).not.toHaveText(line,{timeout:40000});
 await field.press('Enter');
 await expect(page.getByRole('button',{name:'New title'})).toBeVisible();
});
