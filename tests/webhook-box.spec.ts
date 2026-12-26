import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveWebhook } from './fake-hermes-webhooks.mjs';
import { signIn } from './sign-in';

// #5330 (ADR 0078): an Administrator asks the main Agent for a webhook in its chat. The reply gives its secret once, to an
// Administrator alone, and to nobody again; the Activity log says who had it made and who copied its secret, and the Agent's
// page says what its Runs may do. The fake Engine plays the plugin's tool; the tool itself is plugin-webhook-tool.test.mjs's
// and, on the pinned Engine, docs/engine-probes/webhook-chat.md's.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`, lead=randomUUID();
const long=`payments-${'x'.repeat(55)}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Lead'});
 await mkdir('test-results/screenshots',{recursive:true});
 await laneRunAsync(`do $$ begin
  update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const box=(page:Page)=>page.locator(`.app-box[data-box="webhook"]`);
const fits=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const ask=async(page:Page,name:string)=>{
 const words=page.getByLabel('Message',{exact:true});
 await words.fill(`CALL gtmworks_manage_webhook ${JSON.stringify({action:'make',name,power:'full',prompt:'Record the payment.',to_team_chat:false})}\nREPLY The webhook is made.`); await words.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').getByText('The webhook is made.').last()).toBeVisible({timeout:20000});
};

test('an Administrator copies a new webhook\'s secret from the reply once, and no chat, log line or second press has it',async({page})=>{
 test.setTimeout(120000);
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await ask(page,long);
 const card=box(page);
 await expect(card).toContainText(long); await expect(card).toContainText('A new webhook of Lead.');
 const copy=card.getByRole('button',{name:`Copy the secret of ${long}`});
 await expect(copy).toBeVisible();
 for(const [width,height] of [[1440,900],[390,844]] as const) {
  await page.setViewportSize({width,height}); await card.scrollIntoViewIfNeeded();
  expect(await fits(page)).toBe(true);
  expect(await card.evaluate(node=>[...node.querySelectorAll('*')].every(one=>one.getBoundingClientRect().right<=node.getBoundingClientRect().right+1))).toBe(true);
  await page.screenshot({path:`test-results/screenshots/webhook-box-${width}.png`});
 }
 await copy.click();
 await expect(card).toContainText('Secret copied');
 const {secret}=fake.settings.webhooks.get(`${profile}-${long}`);
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(secret);
 // Read again, the reply says that it is gone, and the route gives nothing more.
 await page.reload();
 await expect(card).toContainText('The secret can no longer be copied from here');
 await expect(card.getByRole('button')).toHaveCount(0);
 const id=[...JSON.stringify([...fake.settings.sessions]).matchAll(/secret_copy[^0-9a-f]+([0-9a-f]{32})/g)].at(-1)?.[1];
 if(id) expect((await page.request.post('/api/webhook-secret',{data:{company,copy:id}})).status()).toBe(410);
 // Neither the page nor anything gtmworks's database keeps holds it.
 expect(await page.content()).not.toContain(secret);
 await expect.poll(async()=>(await laneRowsAsync(`select action,actor_name,details->>'webhook' as webhook,details->>'detail' as detail from public.company_log where company_id='${company}' and action like 'agent_webhook_%' order by id`)),{timeout:20000})
  .toEqual([{action:'agent_webhook_made',actor_name:'Omar',webhook:long,detail:'full'},{action:'agent_webhook_secret_copied',actor_name:'Omar',webhook:long,detail:null}]);
 expect(JSON.stringify(await laneRowsAsync(`select l::text as row from public.company_log l where company_id='${company}'`))).not.toContain(secret);
 await page.goto('/c/rs-learning/log');
 await expect(page.getByText(`copied for Lead the secret of the webhook`).first()).toBeVisible();
});

test('a Manager is refused the secret, by the route too',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/chat');
 const copy='a'.repeat(32); fake.settings.webhookSecrets.set(copy,{profile,name:long,secret:'never-given',until:Date.now()+60000});
 expect((await page.request.post('/api/webhook-secret',{data:{company,copy}})).status()).toBe(403);
 expect(await (await page.request.get(`/api/webhook-secret?company=${company}&copy=${copy}`)).json()).toEqual({waits:true});
 expect(fake.settings.webhookSecrets.has(copy)).toBe(true);
});

test('the Agent\'s page says each webhook\'s power, its Routine and its filters, at phone width, with Arabic words in them',async({page})=>{
 giveWebhook(fake.settings,profile,'stranger',{filters:[{field:'city',equals:'القاهرة الجديدة'},{any:[{field:'amount',exists:true},{not:{field:'state',in:['draft','ملغي']}}]}]});
 giveWebhook(fake.settings,profile,'sales',{power:'full',prompt:'سجّل الدفعة في الشيت',skills:['invoices'],routine:{id:'r1',name:'تسجيل المبيعات',own:false,to_team_chat:false}});
 giveWebhook(fake.settings,profile,'told',{power:'full',routine:{id:'r2',name:'told',own:true,to_team_chat:true}});
 await signIn(page,'omar@example.com',`/c/rs-learning/agents/${lead}/tools`);
 const row=(name:string)=>page.getByRole('list',{name:'Webhooks that wake it'}).getByRole('listitem').filter({hasText:name});
 const fact=(name:string,of:string)=>row(name).locator(`[data-fact="${of}"]`);
 await expect(fact(long,'power')).toHaveText('Full power: a run has all a routine of this Agent has, its Apps included.');
 await expect(fact('stranger','power')).toHaveText('Reads and answers: a run only searches the web, reads pages and images, and answers.');
 await expect(fact('stranger','filters')).toHaveText('Only when \u2068city\u2069 is “\u2068القاهرة الجديدة\u2069”; \u2068amount\u2069 is there or not \u2068state\u2069 is one of “\u2068draft\u2069”, “\u2068ملغي\u2069”.');
 await expect(fact('sales','routine')).toHaveText('Hands its events to the routine تسجيل المبيعات.');
 // What a person wrote keeps its own direction beside the English around it.
 expect(await fact('sales','prompt').locator('bdi').allTextContents()).toEqual(['any event','سجّل الدفعة في الشيت']);
 await expect(fact('sales','routine').locator('bdi')).toHaveText('تسجيل المبيعات');
 await expect(fact('sales','skills')).toHaveText('Loads the skills invoices.');
 await expect(row('told').locator('[data-fact="routine"]').first()).toHaveText('Each result goes to this Agent’s Team chat.');
 for(const [width,height] of [[1440,900],[390,844]] as const) {
  await page.setViewportSize({width,height}); await row(long).scrollIntoViewIfNeeded();
  expect(await fits(page)).toBe(true);
  const clipped=await row(long).evaluate(node=>[...node.querySelectorAll('.panel-row__t, .panel-row__d')].some(one=>one.scrollWidth>one.clientWidth+1));
  expect(clipped).toBe(false);
  await row('stranger').scrollIntoViewIfNeeded();
  await page.screenshot({path:`test-results/screenshots/webhook-page-${width}.png`});
 }
});
