import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #28: Settings › Learning lists what each Agent learned: the Skills the Engine's learning graph marks, and no Skill is
// offered a restore (the pinned Engine has no management route over its Skill ledger). Every Agent learns by itself
// (#1483, ADR 0062): the section offers no mode to anyone, and the server refuses a mode, or either of the Engine's write
// approvals, sent anyway. The rules an Agent was told and the Company's lessons left with the rule record (#929).
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const fixture=JSON.parse(readFileSync('tests/engine-schema.json','utf8'));
const company='10000000-0000-0000-0000-000000000001';
const lead=randomUUID();
const writer=randomUUID();
const profile=`co-${company.replaceAll('-','')}`;
const writerProfile=`ag-${writer.replaceAll('-','')}`;
const space=`cs-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.configDefaults=fixture.defaults;
 fake.settings.configSchema={fields:fixture.schema,category_order:[]};
 for(const name of [profile,writerProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,company,{key:null});
 const skillMd=`---\nname: weekly-recap\ndescription: Writes the Friday recap.\n---\n\nDo the thing.\n`;
 fake.settings.skills.set(profile,new Map([['weekly-recap',skillMd]]));
 fake.settings.learnedSkills.set(profile,new Set(['weekly-recap']));
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${writer}','${company}');
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
    ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),
    ('${writer}','${company}','${randomUUID()}','Writer',false,'${writerProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const learning=(email:string,page:import('@playwright/test').Page)=>signIn(page,email,'/c/rs-learning/settings?section=learning');
const learnedRow=(page:import('@playwright/test').Page,text:string)=>page.locator('.ln-row').filter({hasText:text});
const post=(page:import('@playwright/test').Page,body:object)=>page.evaluate(async body=>(await fetch('/api/agent-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).status,body);
const approvals=()=>[profile,writerProfile,space].map(name=>{ const config=fake.settings.profiles.get(name)!.config; return [config.memory?.write_approval,config.skills?.write_approval]; });

test('the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway', async ({page}) => {
 await learning('omar@example.com',page);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 await expect(overlay.getByRole('heading',{name:'Learning',exact:true})).toBeVisible();
 await expect(learnedRow(page,'weekly-recap')).toBeVisible();
 // No mode to choose, for the Company or for one Agent, and no "Learning suggestions".
 await expect(overlay.getByRole('radiogroup')).toHaveCount(0);
 await expect(overlay.getByRole('button',{name:'Apply to every agent'})).toHaveCount(0);
 for(const gone of ['Learning suggestions','For the whole company','Per agent','Asks first','Learns on its own']) await expect(overlay).not.toContainText(gone);
 // The server refuses a mode, for the Company or one Agent, and either write approval, for one Agent or applied to every
 // Agent: the managed configuration holds both (409, held).
 expect(await post(page,{company,mode:'ask'})).toBe(400);
 expect(await post(page,{company,agent:writer,mode:'ask'})).toBe(400);
 for(const setting of ['memory.write_approval','skills.write_approval']) {
  expect(await post(page,{company,agent:writer,setting,value:true}),setting).toBe(409);
  expect(await post(page,{company,every:true,setting,value:true}),`${setting} for every Agent`).toBe(409);
 }
 expect(approvals(),'no profile was written').toEqual([[undefined,undefined],[undefined,undefined],[undefined,undefined]]);
});

test('a Skill an Agent learned on its own is listed with its mark and no restore', async ({page}) => {
 await learning('omar@example.com',page);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 // A Skill the Engine says the Agent wrote on its own is listed with its mark and no control at all.
 const skill=learnedRow(page,'weekly-recap');
 await expect(skill).toContainText('Learned on its own');
 await expect(skill.locator('button')).toHaveCount(0);
 await expect(overlay.getByRole('button',{name:/Restore|previous version/})).toHaveCount(0);
 // It is the section's one learned row: no rule an Agent was told and no lesson is drawn (#929).
 await expect(page.locator('.ln-row')).toHaveCount(1);
});

test('a Manager and a Contributor read what was learned with no control', async ({page}) => {
 await learning('manager@example.com',page);
 await expect(learnedRow(page,'weekly-recap')).toBeVisible();
 await expect(page.getByRole('dialog',{name:'Settings'}).getByRole('radiogroup')).toHaveCount(0);
 await page.context().clearCookies();
 await learning('reviewer@example.com',page);
 await expect(page.getByText('This is changed by an Administrator only. You see it read only.')).toBeVisible();
 await expect(learnedRow(page,'weekly-recap')).toBeVisible();
 await expect(page.getByRole('button',{name:/Restore|previous version/})).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Settings'}).getByRole('radiogroup')).toHaveCount(0);
});
