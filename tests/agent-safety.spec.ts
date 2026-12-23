import { test, expect, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';

// The Tools and safety slice of #3707 (design-reference-layout/app/agent-tools.js "When it asks first", "Safety and
// network"): how an Agent asks before a risky step, the commands it never runs, what a Routine does with a risky step and
// nobody there, when it stops after refusals, hiding secrets in what it writes, and the sites it never opens. Each is the
// Engine's own key of the Agent's profile, written by an Administrator and logged once; every other Role reads them, and
// every other key of the Engine's approvals and security stays refused, whoever asks.
const company='10000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const viewer='20000000-0000-0000-0000-000000000004';
const fixture=JSON.parse(readFileSync('tests/engine-schema.json','utf8'));

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{
 fake=await laneHermes();
 fake.settings.configDefaults=fixture.defaults;
 fake.settings.configSchema={fields:fixture.schema,category_order:[]};
});
test.afterEach(async()=>{ await fake?.close(); });

async function scout(config:object={}) {
 const id=randomUUID(); const profile=`ag-${id.replaceAll('-','')}`; const name=`Scout ${id.slice(0,4)}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${id}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','${name}',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
 end $$;`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{},display_name:name});
 return {id,profile,name};
}
const configOf=(profile:string)=>fake.settings.profiles.get(profile)?.config??{};
const access=(person:string,agent:string)=>laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${person}','${agent}') on conflict do nothing`);
const logged=(agent:string)=>laneRowsAsync<{setting:string,old:unknown,new:unknown}>(`select details->>'setting' as setting,details->'old' as old,details->'new' as new
 from public.company_log where company_id='${company}' and agent_id='${agent}' and action='agent_setting_changed' order by id`);
const panelOf=(page:Page)=>page.getByRole('tabpanel',{name:'Tools'});

test('an Administrator sets how an Agent asks first and what it keeps away from, the Engine keeps each, and each is logged once',async({page})=>{
 const {id,profile,name}=await scout();
 await signIn(page,'omar@example.com',`/c/rs-learning/agents/${id}/tools`);
 const panel=panelOf(page);
 await expect(panel.getByRole('heading',{name:'When it asks first'})).toBeVisible();
 // The Engine's own defaults on a fresh profile.
 const modes=panel.getByRole('radiogroup',{name:'Approval mode'});
 await expect(modes.getByRole('radio',{name:/Smart guardian/})).toHaveAttribute('aria-checked','true');
 await expect(panel.getByLabel('When a Routine meets a risky step and nobody is there')).toHaveValue('deny');
 await expect(panel.getByLabel('After this many refusals in a row, stop and ask what to do')).toHaveValue('3');
 await expect(panel.getByRole('switch',{name:'Hide secrets in what it writes'})).toHaveAttribute('aria-checked','true');
 await expect(panel.getByText('Unattended Runs and board cards run without per-call approval (ADR 0040).')).toBeVisible();

 await modes.getByRole('radio',{name:/Ask every time/}).click();
 await expect.poll(()=>configOf(profile).approvals?.mode).toBe('manual');
 // Never ask is confirmed first; Cancel leaves the mode as it was.
 await modes.getByRole('radio',{name:/Never ask/}).click();
 const confirm=panel.getByRole('alertdialog');
 await expect(confirm).toContainText(`Let ${name} run everything without asking?`);
 await confirm.getByRole('button',{name:'Cancel'}).click();
 await expect(confirm).toBeHidden();
 expect(configOf(profile).approvals?.mode).toBe('manual');
 await modes.getByRole('radio',{name:/Never ask/}).click();
 await panel.getByRole('alertdialog').getByRole('button',{name:'Never ask'}).click();
 await expect.poll(()=>configOf(profile).approvals?.mode).toBe('off');
 await expect(modes.getByRole('radio',{name:/Never ask/})).toHaveAttribute('aria-checked','true');

 // The commands it never runs: one added, a repeat refused, one removed.
 const never=panel.getByRole('group',{name:'Never run, whatever the mode'});
 const command=never.getByRole('textbox',{name:'Command or pattern'});
 await command.fill('git push --force*'); await never.getByRole('button',{name:'Add'}).click();
 await command.fill('rm -rf /'); await command.press('Enter');
 await expect.poll(()=>configOf(profile).approvals?.deny).toEqual(['git push --force*','rm -rf /']);
 await command.fill('rm -rf /'); await never.getByRole('button',{name:'Add'}).click();
 await expect(never.getByRole('alert')).toHaveText('Write a command or pattern of up to 200 characters that is not listed yet.');
 await expect(command).toHaveAttribute('aria-invalid','true');
 await never.getByRole('button',{name:'Remove rm -rf /'}).click();
 await expect.poll(()=>configOf(profile).approvals?.deny).toEqual(['git push --force*']);
 await expect(never.getByRole('listitem')).toHaveCount(1);

 await panel.getByLabel('When a Routine meets a risky step and nobody is there').selectOption({label:'Run the step without an OK'});
 await expect.poll(()=>configOf(profile).approvals?.cron_mode).toBe('approve');
 await panel.getByLabel('After this many refusals in a row, stop and ask what to do').selectOption({label:'Never stop'});
 await expect.poll(()=>configOf(profile).approvals?.denial_breaker_threshold).toBe(0);
 await panel.getByRole('switch',{name:'Hide secrets in what it writes'}).click();
 await expect.poll(()=>configOf(profile).security?.redact_secrets).toBe(false);

 // The sites it never opens: the list is on while it holds a site, and a value that is not a site is refused here.
 const sites=panel.getByRole('group',{name:'Sites it never opens'});
 const site=sites.getByRole('textbox',{name:'Site'});
 await site.fill('not a site'); await sites.getByRole('button',{name:'Add'}).click();
 await expect(sites.getByRole('alert')).toHaveText('Give a site like example.com or *.example.com that is not listed yet.');
 await site.fill('*.onion'); await sites.getByRole('button',{name:'Add'}).click();
 await expect.poll(()=>configOf(profile).security?.website_blocklist).toEqual({domains:['*.onion'],enabled:true});
 await sites.getByRole('button',{name:'Remove *.onion'}).click();
 await expect.poll(()=>configOf(profile).security?.website_blocklist).toEqual({domains:[],enabled:false});
 await expect(panel.getByText('works only in an Administrator’s chat')).toBeVisible();

 // A reload reads back what the Engine holds.
 await page.reload();
 await expect(panelOf(page).getByRole('radiogroup',{name:'Approval mode'}).getByRole('radio',{name:/Never ask/})).toHaveAttribute('aria-checked','true');
 await expect(panelOf(page).getByRole('group',{name:'Never run, whatever the mode'}).getByRole('listitem')).toHaveText(['git push --force*']);

 // One row per change, a list logged as its items.
 await expect.poll(async()=>(await logged(id)).map(row=>[row.setting,row.new])).toEqual([
  ['approvals.mode','manual'],['approvals.mode','off'],['approvals.deny','git push --force*'],['approvals.deny','git push --force*, rm -rf /'],
  ['approvals.deny','git push --force*'],['approvals.cron_mode','approve'],['approvals.denial_breaker_threshold',0],['security.redact_secrets',false],
  ['security.website_blocklist.domains','*.onion'],['security.website_blocklist.enabled',true],['security.website_blocklist.domains',''],['security.website_blocklist.enabled',false]]);
});

test('a command added on a page opened before another Administrator added theirs keeps both, and the page shows both',async({page})=>{
 const {id,profile}=await scout({approvals:{deny:['git push --force*']}});
 await signIn(page,'omar@example.com',`/c/rs-learning/agents/${id}/tools`);
 const never=panelOf(page).getByRole('group',{name:'Never run, whatever the mode'});
 await expect(never.getByRole('listitem')).toHaveText(['git push --force*']);
 // Another Administrator's change, after this page read the list.
 configOf(profile).approvals.deny=['git push --force*','curl *'];
 await never.getByRole('textbox',{name:'Command or pattern'}).fill('rm -rf /'); await never.getByRole('button',{name:'Add'}).click();
 await expect.poll(()=>configOf(profile).approvals?.deny).toEqual(['git push --force*','curl *','rm -rf /']);
 await expect(never.getByRole('listitem')).toHaveText(['git push --force*','curl *','rm -rf /']);
});

test('a Manager and a Viewer read how an Agent asks first and change nothing; every other approval and security key is refused, whoever asks',async({page})=>{
 const {id,profile}=await scout({approvals:{mode:'manual',deny:['git push --force*']},security:{website_blocklist:{enabled:true,domains:['pastebin.com']}}});
 await access(manager,id); await access(viewer,id);
 for(const who of ['manager@example.com','viewer@example.com']) {
  await signIn(page,who,`/c/rs-learning/agents/${id}/tools`);
  const panel=panelOf(page);
  const modes=panel.getByRole('radiogroup',{name:'Approval mode'});
  await expect(modes.getByRole('radio',{name:/Ask every time/})).toHaveAttribute('aria-checked','true');
  for(const radio of await modes.getByRole('radio').all()) await expect(radio).toBeDisabled();
  await expect(panel.getByRole('group',{name:'Never run, whatever the mode'}).getByRole('listitem')).toHaveText(['git push --force*']);
  await expect(panel.getByRole('group',{name:'Sites it never opens'}).getByRole('listitem')).toHaveText(['pastebin.com']);
  await expect(panel.getByRole('button',{name:/^Remove /})).toHaveCount(0);
  await expect(panel.getByRole('textbox',{name:'Command or pattern'})).toHaveCount(0);
  await expect(panel.getByLabel('When a Routine meets a risky step and nobody is there')).toBeDisabled();
  await expect(panel.getByRole('switch',{name:'Hide secrets in what it writes'})).toBeDisabled();
  await expect(panel.getByText('Only an Administrator changes how it asks first and what it keeps away from.')).toBeVisible();
  // A direct request is refused by the server, as the page offers no control.
  const asked=await page.request.post('/api/agent-settings',{data:{company,agent:id,setting:'approvals.mode',value:'off'}});
  expect(asked.status(),who).toBe(403);
  await page.context().clearCookies();
 }
 // An Administrator too: the keys the Tools tab does not draw stay gtmworks's own.
 await signIn(page,'omar@example.com',`/c/rs-learning/agents/${id}/tools`);
 for(const [setting,value] of [['approvals.unattended_mode','deny'],['approvals.timeout',5],['security.allow_private_urls',true],['security.website_blocklist.shared_files',['/etc/passwd']]] as const) {
  const asked=await page.request.post('/api/agent-settings',{data:{company,agent:id,setting,value}});
  expect(asked.status(),setting).toBe(403);
 }
 const bad=await page.request.post('/api/agent-settings',{data:{company,agent:id,setting:'approvals.deny',value:['ok','ok']}});
 expect(bad.status()).toBe(400);
 expect(configOf(profile).approvals).toEqual({mode:'manual',deny:['git push --force*']});
 expect(configOf(profile).security).toEqual({website_blocklist:{enabled:true,domains:['pastebin.com']}});
 expect(await logged(id)).toEqual([]);
});
