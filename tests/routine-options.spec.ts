import { test, expect, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';
import {openedRow} from './opened-row';

// The Routines slice of #3707: how a Routine runs beyond its schedule ("How it runs": how many times, how late a missed run
// may start, catching up, effort, tools, where its result and failures go, the page it watches and the Routines it
// follows), a one-time Routine, a Routine made from one of the Engine's blueprints, and the commands that repeat work
// inside a chat (/loop, /heartbeat) or ask for suggested automations (/suggestions). Each change is the Engine's own field
// of the Agent's job, written to its own profile and one Company log row; a Viewer reads what differs and changes nothing.
const company='10000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const viewer='20000000-0000-0000-0000-000000000004';

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{ fake=await laneHermes(); });
test.afterEach(async()=>{ await fake?.close(); });

const nextAt9=()=>`${new Date(Date.now()+864e5).toISOString().slice(0,10)}T09:00:00.000Z`;
const job=(id:string,name:string,extra:object={})=>({id,name,prompt:name,skills:[],skill:null,model:null,provider:null,schedule:{kind:'cron',expr:'0 9 * * *',display:'0 9 * * *'},schedule_display:'0 9 * * *',
 repeat:{times:null,completed:0},enabled:true,state:'scheduled',paused_at:null,paused_reason:null,created_at:'2026-11-20T08:00:00Z',
 next_run_at:nextAt9(),last_run_at:null,last_status:null,last_error:null,deliver:'local',origin:null,timezone:'UTC',...extra});
// An Agent of its own, its profile holding two Routines: a weekly report, and the numbers it follows.
async function scout() {
 const id=randomUUID(); const profile=`ag-${id.replaceAll('-','')}`;
 const name=`Scout ${id.slice(0,4)}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${id}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','${name}',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
 end $$;`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:name});
 const report=randomUUID().replaceAll('-','').slice(0,12); const numbers=randomUUID().replaceAll('-','').slice(0,12);
 fake.settings.cron.set(profile,[job(report,'Weekly report'),job(numbers,'Collect the numbers')]);
 return {id,profile,name,report,numbers};
}
// The Agent is asked for only while Settings lists more than one; the lane may hold only this one.
const chooseAgent=async(form:ReturnType<Page['locator']>,name:string)=>{ const pick=form.getByRole('combobox',{name:'Agent'}); if(await pick.count()) await pick.selectOption({label:name}); };
const logged=(agent:string,act:string)=>laneRowsAsync<{details:Record<string,unknown>}>(`select details from public.company_log where company_id='${company}' and agent_id='${agent}' and action='${act}' order by id`);
const tabRow=(page:Page,name:string)=>page.getByRole('tabpanel',{name:'Routines'}).locator('.rt-row').filter({hasText:name});
// The Agent's own section of Settings › Routines, among the other Agents the lane holds.
const own=(page:Page,name:string)=>page.getByRole('main',{name:'Settings'}).locator('.dp-sec').filter({has:page.locator('.dp-label',{hasText:name})});
const access=(person:string,agent:string)=>laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${person}','${agent}') on conflict do nothing`);

test('a Manager sets how a Routine runs on the Agent\'s Routines tab, the Engine keeps it, the row says it, and it is logged once',async({page})=>{
 const {id,profile,report,numbers}=await scout();
 fake.settings.cronTargets=[{id:'telegram',name:'Telegram',home_target_set:true,home_env_var:null}];
 await access(manager,id);
 await signIn(page,'manager@example.com',`/c/rs-learning/agents/${id}/routines`);
 const row=await openedRow(tabRow(page,'Weekly report'));
 await row.getByRole('button',{name:'How Weekly report runs'}).click();
 const form=row.getByRole('form',{name:'How it runs'});
 await form.getByRole('radio',{name:'A set number of times, then it stops'}).check();
 await form.getByRole('spinbutton',{name:'Number of runs'}).fill('3');
 await form.getByRole('spinbutton',{name:'A missed run may still start, in minutes late'}).fill('30');
 await form.getByRole('combobox',{name:'After time offline'}).selectOption({label:'Skip the runs it missed'});
 await form.getByRole('combobox',{name:'How hard it thinks'}).selectOption({label:'High'});
 await form.getByRole('radio',{name:'Only the ones checked'}).check();
 await form.getByRole('group',{name:'Tools it may use'}).getByRole('checkbox').first().check();
 await form.getByRole('checkbox',{name:'Telegram'}).check();
 await form.getByRole('combobox',{name:'When a run fails, tell'}).selectOption({label:'The Agent\'s team chat'});
 await form.getByRole('textbox',{name:'Watch a web page'}).fill('https://example.com/pricing');
 await form.getByRole('checkbox',{name:'Collect the numbers'}).check();
 await form.getByRole('button',{name:'Save'}).click();
 await expect(form).toBeHidden();
 // The row says what differs from the Engine's defaults, and the focus is back on the link that opened the form.
 await expect(row).toContainText('Runs 3 times, 0 done');
 await expect(row).toContainText('May start 30 min late');
 await expect(row).toContainText('Skips runs it missed');
 await expect(row).toContainText('Thinking: High');
 await expect(row).toContainText('Also to: telegram');
 await expect(row).toContainText('Failures to: The Agent\'s team chat');
 await expect(row).toContainText('Watches https://example.com/pricing');
 await expect(row).toContainText('After: Collect the numbers');
 await expect(row.getByRole('button',{name:'How Weekly report runs'})).toBeFocused();
 const held=fake.settings.cron.get(profile)!.find(each=>each.id===report)!;
 expect([held.repeat.times,held.grace_minutes,held.catch_up,held.reasoning_effort,held.deliver,held.failure_deliver,held.monitor_url,held.context_from])
  .toEqual([3,30,false,'high','telegram','bot-chat','https://example.com/pricing',[numbers]]);
 expect(held.enabled_toolsets).toHaveLength(1);
 await expect.poll(async()=>(await logged(id,'routine_options_changed')).map(row=>row.details.new)).toEqual(['repeat grace catch_up effort toolsets also_to failures_to watch after']);
 // Put back on the Engine's defaults, which the row then no longer mentions.
 await row.getByRole('button',{name:'How Weekly report runs'}).click();
 await form.getByRole('radio',{name:'Until it is switched off'}).check();
 await form.getByRole('combobox',{name:'How hard it thinks'}).selectOption({label:'The model\'s own'});
 await form.getByRole('textbox',{name:'Watch a web page'}).fill('');
 await form.getByRole('button',{name:'Save'}).click();
 await expect(form).toBeHidden();
 await expect(row).not.toContainText('Runs 3 times');
 await expect(row).not.toContainText('Thinking:');
 await expect(row).not.toContainText('Watches');
 await expect.poll(async()=>(await logged(id,'routine_options_changed')).map(row=>row.details.new)).toEqual(['repeat grace catch_up effort toolsets also_to failures_to watch after','repeat effort watch']);
 // A number out of range is said under its field, and nothing is sent.
 await row.getByRole('button',{name:'How Weekly report runs'}).click();
 await form.getByRole('radio',{name:'A set number of times, then it stops'}).check();
 await form.getByRole('spinbutton',{name:'Number of runs'}).fill('0');
 await form.getByRole('button',{name:'Save'}).click();
 await expect(form.getByText('Write a whole number from 1 to 1000.')).toBeVisible();
 await expect(form.getByRole('spinbutton',{name:'Number of runs'})).toBeFocused();
 await form.getByRole('button',{name:'Cancel'}).click();
 expect((await logged(id,'routine_options_changed')).length).toBe(2);
});

test('a one-time Routine is added and says Once, and the Activity log names how a Routine\'s run options changed',async({page})=>{
 const {id,profile,name}=await scout();
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=routines');
 const overlay=page.getByRole('main',{name:'Settings'});
 const mine=own(page,name);
 await mine.getByRole('button',{name:'Add a routine'}).click();
 await overlay.getByLabel('What to do').fill('Post the launch note');
  await overlay.getByLabel('When',{exact:true}).selectOption({label:'Once, on a day'});
 const day=new Date(Date.now()+3*864e5);
 const date=`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
 await overlay.locator('#rt-n-date').fill(date);
 await overlay.locator('#rt-n-time').fill('10:30');
 await overlay.getByRole('button',{name:'Add',exact:true}).click();
 const row=mine.locator('.rt-row').filter({hasText:'Post the launch note'});
 await expect(row).toContainText('Once');
 const made=fake.settings.cron.get(profile)!.find(each=>each.prompt==='Post the launch note')!;
 expect(made.schedule.kind).toBe('once');
 expect(made.repeat.times).toBe(1);
 // A day already past is said in the form, before the Engine is asked.
 await mine.getByRole('button',{name:'Add a routine'}).click();
 await overlay.getByLabel('What to do').fill('Too late');
 await overlay.getByLabel('When',{exact:true}).selectOption({label:'Once, on a day'});
 await overlay.locator('#rt-n-date').fill('2020-01-01');
 await overlay.getByRole('button',{name:'Add',exact:true}).click();
 await expect(overlay.getByText('Choose a day and time that has not passed yet.')).toBeVisible();
 expect(fake.settings.cron.get(profile)!.some(each=>each.prompt==='Too late')).toBe(false);
 await overlay.getByRole('button',{name:'Cancel'}).click();
 // How a Routine runs, changed in Settings, is one line of the Activity log naming the parts in words.
 const weekly=await openedRow(mine.locator('.rt-row').filter({hasText:'Weekly report'}));
 await weekly.getByRole('button',{name:'How Weekly report runs'}).click();
 await weekly.getByRole('combobox',{name:'How hard it thinks'}).selectOption({label:'Low'});
 await weekly.getByRole('button',{name:'Save'}).click();
 await expect(weekly).toContainText('Thinking: Low');
 await page.goto('/c/rs-learning/log');
 await expect(page.getByRole('listitem').filter({hasText:`changed how a routine of ${name} runs`}).first()).toContainText('how hard it thinks');
});

test('an Owner makes a Routine from a blueprint at their own time, sent to the team chat, and asks for suggestions in a chat',async({page})=>{
 const {id,profile,name}=await scout();
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=routines');
 const overlay=page.getByRole('main',{name:'Settings'});
 await overlay.getByRole('button',{name:'Start from a blueprint'}).click();
 const form=overlay.getByRole('form',{name:'Start from a blueprint'});
 await chooseAgent(form,name);
 await form.getByRole('combobox',{name:'Blueprint'}).selectOption({label:'Custom reminder'});
 await expect(form.getByText('A recurring reminder in your own words, on your schedule.')).toBeVisible();
 await form.getByRole('textbox',{name:'Remind me to…'}).fill('post the weekly numbers');
 await form.getByLabel('What time?').fill('16:00');
 await form.getByRole('combobox',{name:'Repeat on'}).selectOption({label:'Weekdays'});
 await expect(form.getByRole('checkbox',{name:`Send the result to ${name}’s team chat`})).toBeChecked();
 await expect(form.getByRole('link',{name:'Ask for suggestions'})).toHaveAttribute('href',`/c/rs-learning/chat/${id}?say=suggestions`);
 await form.getByRole('button',{name:'Add the routine'}).click();
 await expect(form).toBeHidden();
 const row=own(page,name).locator('.rt-row').filter({hasText:'Custom reminder'});
 await expect(row).toBeVisible();
 await openedRow(row);
 await expect(row.getByRole('switch',{name:'Send the result of “Custom reminder” to the team chat'})).toHaveAttribute('aria-checked','true');
 const made=fake.settings.cron.get(profile)!.find(each=>each.name==='Custom reminder')!;
 expect([made.prompt,made.schedule.expr,made.deliver]).toEqual(['Remind the user: post the weekly numbers','0 16 * * 1-5','bot-chat']);
 expect(made.timezone).toBeTruthy();
 await expect.poll(async()=>(await logged(id,'routine_blueprint_used')).map(row=>[row.details.routine,row.details.routine_id])).toEqual([['Custom reminder',made.id]]);
 // A slot left empty is asked for before anything is sent; one the Engine refuses comes back in its own words, and
 // nothing more is made.
 await overlay.getByRole('button',{name:'Start from a blueprint'}).click();
 await chooseAgent(form,name);
 await form.getByRole('combobox',{name:'Blueprint'}).selectOption({label:'Important-mail monitor'});
 const criteria=form.getByRole('textbox',{name:'Only notify me if the mail…'});
 await criteria.fill('');
 await form.getByRole('button',{name:'Add the routine'}).click();
 expect(await criteria.evaluate(field=>(field as HTMLInputElement).validity.valueMissing)).toBe(true);
 await form.getByRole('button',{name:'Cancel'}).click();
 const refused=await page.request.post('/api/agent-routines',{data:{company,agent:id,action:'blueprint',blueprint:'important-mail',values:{criteria:''},timezone:'UTC'}});
 expect(refused.status()).toBe(400);
 expect(await refused.json()).toMatchObject({error:'routineRefused',reason:expect.stringContaining('missing required value: criteria')});
 expect(fake.settings.cron.get(profile)!.filter(each=>each.name==='Important-mail monitor')).toHaveLength(0);
});

test('a Manager opens the Agent\'s chat with /loop or /heartbeat started, and a Viewer reads how a Routine runs with nothing to change',async({page})=>{
 const {id,profile,report}=await scout();
 Object.assign(fake.settings.cron.get(profile)!.find(each=>each.id===report)!,{repeat:{times:5,completed:2},reasoning_effort:'high',script:'collect.py'});
 await access(manager,id);
 await signIn(page,'manager@example.com',`/c/rs-learning/agents/${id}/routines`);
 const panel=page.getByRole('tabpanel',{name:'Routines'});
 const chats=panel.locator('.rt-chats');
 await expect(chats.getByRole('link',{name:'Repeat a prompt'})).toHaveAttribute('href',`/c/rs-learning/chat/${id}?say=loop`);
 await expect(chats.getByRole('link',{name:'Check in regularly'})).toHaveAttribute('href',`/c/rs-learning/chat/${id}?say=heartbeat`);
 await expect(chats.getByRole('link',{name:'Ask for suggestions'})).toHaveAttribute('href',`/c/rs-learning/chat/${id}?say=suggestions`);
 await chats.getByRole('link',{name:'Repeat a prompt'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/chat/${id}$`));
 await expect(page.getByRole('textbox',{name:'Message'})).toHaveValue('/loop ');
 await page.context().clearCookies();
 await access(viewer,id);
 try {
  await signIn(page,'viewer@example.com',`/c/rs-learning/agents/${id}/routines`);
  const row=await openedRow(tabRow(page,'Weekly report'));
  await expect(row).toContainText('Runs 5 times, 2 done');
  await expect(row).toContainText('Thinking: High');
  await expect(row).toContainText('Runs a script on the engine');
  await expect(row.getByRole('button',{name:'How Weekly report runs'})).toHaveCount(0);
  await expect(page.getByRole('tabpanel',{name:'Routines'}).locator('.rt-chats')).toHaveCount(0);
  // The route refuses a Viewer's change and the blueprints read.
  const answer=await page.request.post('/api/agent-routines',{data:{company,agent:id,action:'options',routine:report,options:{repeat:1}}});
  expect(answer.status()).toBe(403);
  expect((await page.request.get(`/api/agent-routines/blueprints?company=${company}&agent=${id}`)).status()).toBe(403);
  expect(fake.settings.cron.get(profile)!.find(each=>each.id===report)!.repeat.times).toBe(5);
 } finally { await laneRunAsync(`delete from public.member_agent_access where person_id='${viewer}' and agent_id='${id}'`); }
});

// #4204: what the App has is the plugin's to say (tests/fake-hermes.mjs answers as gtmworks-plugin/routine_looks.py does).
test('a Manager has a Routine run only when something is new, the row says so with what it saved, and a Viewer reads it with nothing to change',async({page})=>{
 const {id,profile,report}=await scout();
 Object.assign(fake.settings,{lookKinds:[{id:'crm.lead',name:'Lead'},{id:'sale.order',name:'Sales Order'}],
  lookFields:[{id:'state',name:'Status',type:'selection',compares:['is','not'],options:[{id:'sale',name:'Sales Order'}]}]});
 await access(manager,id); await access(viewer,id);
 await signIn(page,'manager@example.com',`/c/rs-learning/agents/${id}/routines`);
 const row=await openedRow(tabRow(page,'Weekly report'));
 await row.getByRole('button',{name:'How Weekly report runs'}).click();
 const form=row.getByRole('form',{name:'How it runs'});
 await form.getByRole('checkbox',{name:'Only when something is new'}).check();
 await form.getByRole('combobox',{name:'Kind of record'}).selectOption('sale.order');
 await form.getByRole('combobox',{name:'Only records where'}).selectOption('state');
 await form.getByRole('combobox',{name:'With'}).selectOption('sale');
 await form.getByRole('button',{name:'Save'}).click();
 await expect(form).toBeHidden();
 await expect(row).toContainText('Only when something is new in Odoo: Sales Order where Status is Sales Order');
 await expect(row).toContainText('Hasn\'t looked yet');
 expect(fake.settings.cron.get(profile)?.find(each=>each.id===report)?.script).toBe(`gtmworks-look-${report}.py`);
 expect((await logged(id,'routine_options_changed')).map(each=>each.details.new)).toEqual(['only_new']);
 // A script in the choice, sent past the form, is refused and changes nothing.
 const answer=await page.evaluate(async([company,agent,routine])=>(await fetch('/api/agent-routines',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({company,agent,action:'look',routine,look:{source:'odoo',kind:'sale.order',filter:null,script:'x.py'}})})).status,[company,id,report]);
 expect(answer).toBe(400);
 Object.assign(fake.settings.looks.get(report),{looked_at:Date.now()/1000-60,outcome:'nothing',saved:14});
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com',`/c/rs-learning/agents/${id}/routines`);
 await expect(tabRow(page,'Weekly report')).toContainText('Wake-ups saved: 14');
 await expect(tabRow(page,'Weekly report').getByRole('button',{name:'How Weekly report runs'})).toBeHidden();
 expect(await page.evaluate(async([company,agent])=>(await fetch(`/api/agent-routines/looks?company=${company}&agent=${agent}&source=odoo`)).status,[company,id])).toBe(403);
});

test('a Routine that starts after other Agents\' Routines says how each stands, at phone width, and nothing of an Agent the reader does not see',async({page})=>{
 const waits=await scout(),shown=await scout(),hidden=await scout();
 const long='خطة الإعلانات اليومية لكل الحملات المفتوحة على كل المنصات مع مراجعة الميزانية والنتائج قبل بداية اليوم';
 const job=fake.settings.cron.get(waits.profile)!.find(each=>each.id===waits.report)!;
 Object.assign(job,{name:long,script:`gtmworks-after-${waits.report}.py`});
 const at=(hour:number)=>Date.parse(`2026-12-26T0${hour}:00:00Z`)/1000;
 const from=(one:typeof shown,name:string,state:string,times:object={})=>({profile:one.profile,job:one.numbers,agent:one.name,name,state,at:null,good:null,removed:false,...times});
 fake.settings.starts.set(waits.report,{job:waits.report,slept:false,ran_at:null,ran_as:null,sources:[from(shown,long,'done',{at:at(6),good:at(6)}),from(shown,'Sales check','failed',{at:at(7),good:at(5)}),
  from(shown,'Stock check','running',{at:at(8)}),from(shown,'Visits check','not_run'),from(shown,'Leads check','paused',{good:at(5)}),from(shown,'Weekly check','not_today',{good:at(5)}),from(hidden,'Payroll check','failed',{at:at(7)})]});
 await access(manager,waits.id); await access(manager,shown.id);
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'manager@example.com',`/c/rs-learning/agents/${waits.id}/routines`);
 const row=await openedRow(tabRow(page,long)); const list=row.locator('.rt-starts');
 await expect(row).toContainText('When others finish. At the latest: ');
 await expect(list).toContainText('Starts after:');
 const lines=list.getByRole('listitem'); await expect(lines).toHaveCount(7);
 for(const [index,said] of [/finished its run of /,/Sales check of .*its run of .* failed.*last good run /,/running since .*no good run yet/,/hasn’t run today.*no good run yet/,/is off, so it isn’t waited for.*last good run /,/isn’t scheduled today, so it isn’t waited for.*last good run /].entries()) await expect(lines.nth(index)).toContainText(said);
 await expect(lines.nth(6)).toHaveText('another Agent’s Routine');
 await expect(page.locator('body')).not.toContainText('Payroll check'); await expect(page.locator('body')).not.toContainText(hidden.name);
 await expect(row).not.toContainText('script on the engine');
 // The long Arabic name wraps inside the row: nothing is wider than the phone.
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 for(const line of await lines.all()) { const box=(await line.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(390); }
 // What Hermes would run in place of the wait is not offered beside it.
 await row.getByRole('button',{name:`How ${long} runs`}).click();
 const form=row.getByRole('form',{name:'How it runs'});
 await expect(form).toContainText('An Administrator asks the main Agent to change that.');
 await expect(form.getByRole('textbox',{name:'Watch a web page'})).toHaveCount(0);
});
