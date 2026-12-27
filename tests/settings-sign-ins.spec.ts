import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { newVault } from './fake-hermes-socket/vault.mjs';
import { laneHermes } from './lane-hermes';
import { serverLogOf } from './lane.mjs';
import { signIn } from './sign-in';

// #5403 (ADR 0098): Settings › Saved sign-ins, from the page to the Engine's vault and back to an Agent's fill. The fake Engine keeps
// one vault, as the Company's Engine does, which its `browser_vault` and Hermes's own `vault.*` calls both read
// (tests/fake-hermes-socket/vault.mjs, docs/engine-probes/vault.md).
const company='10000000-0000-0000-0000-000000000001'; const aleem='10000000-0000-0000-0000-000000000002';
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`; const agent=randomUUID();
const address='/c/rs-learning/settings?section=sign-ins'; const route='/api/saved-sign-ins';
let fake:Awaited<ReturnType<typeof laneHermes>>;
const vault=()=>fake.settings.chat.vault;
const shop={handle:'vault_shop',origin:'https://shop.example',name:'ads@example.com',password:'kept-5403'};

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id in ('${omar}','${manager}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.beforeEach(()=>{ Object.assign(vault(),newVault()); fake.settings.boxes=()=>[]; });

const rows=(page:Page)=>page.locator('#si-list li');
const press=async(page:Page,...keys:string[])=>{ for(const key of keys) await page.keyboard.press(key); };
/** Every row of gtmworks's own tables, and all its server wrote, that hold these words. */
const kept=async(words:string)=>[...(await laneRowsAsync<{table_name:string}>(`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
  and position('${words}' in query_to_xml(format('select * from public.%I',table_name),true,false,'')::text)>0`)).map(row=>row.table_name),
 ...(await readFile(serverLogOf(),'utf8')).includes(words)?['the server\'s log']:[]];
/** One Turn of the Agent's in a new private Conversation that calls its `browser_vault`. */
async function turn(page:Page,args:object,says:string) {
 fake.settings.reply=()=>says; await page.goto('/c/rs-learning/chat');
 const words=page.getByLabel('Message',{exact:true}); await words.fill(`CALL browser_vault ${JSON.stringify(args)}\nREPLY ${says}`); await words.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').getByText(says).last()).toBeVisible({timeout:20000});
}

test('an Administrator adds, changes and removes a sign-in with the keyboard alone, an Agent fills it with no box, and the passwords are kept by the Engine\'s vault only',async({page})=>{
 test.setTimeout(150000);
 const answers:string[]=[]; page.on('response',response=>{ if(/\/api\/(saved-sign-ins|settings-parts)/.test(response.url())) void response.text().then(text=>answers.push(text),()=>{}); });
 await signIn(page,'omar@example.com',address);
 await expect(page.getByText('No sign-in is saved yet.')).toBeVisible();
 await expect(page.getByText('Backups do not include these sign-ins.')).toBeVisible();
 // Add: its site is cut to its origin before it is saved.
 await page.getByLabel('Site address').focus(); await page.keyboard.insertText('https://shop.example/login?next=/orders');
 await expect(page.locator('#si-new-works')).toHaveText('Works on shop.example only.');
 await press(page,'Tab'); await page.keyboard.insertText('ads@example.com'); await press(page,'Tab'); await page.keyboard.insertText('كلمة-First-5403');
 await expect(page.locator('#si-new-password')).toHaveAttribute('type','password');
 await press(page,'Tab'); await page.keyboard.insertText('حساب الإعلانات'); await press(page,'Enter');
 await expect(rows(page)).toHaveCount(1); await expect(rows(page)).toContainText('shop.example'); await expect(rows(page)).toContainText('ads@example.com · حساب الإعلانات'); await expect(rows(page).locator('time')).toBeVisible();
 await expect(page.locator('#si-new-site')).toBeFocused(); await expect(page.locator('#si-new-password')).toHaveValue('');
 expect(vault().items.map(({origin,name,password})=>[origin,name,password])).toEqual([['https://shop.example','ads@example.com','كلمة-First-5403']]);
 const {handle}=vault().items[0];
 // The Agent fills it on its Screen, and no box is put in the chat.
 vault().page='https://shop.example'; await turn(page,{action:'fill',handle},'I signed in.');
 expect(vault().filled).toEqual([handle]); await expect(page.locator('.app-box')).toHaveCount(0);
 // Change: the password alone; the fields left empty keep what is there, and the next fill is of the new one.
 await page.goto(address); const change=page.getByRole('button',{name:'Change the sign-in ads@example.com for shop.example'});
 await change.focus(); await press(page,'Enter'); await page.getByLabel('New password').focus(); await page.keyboard.insertText('كلمة-Second-5403'); await press(page,'Enter');
 await expect(page.getByLabel('New password')).toHaveCount(0); await expect(change).toBeFocused();
 expect(vault().items).toHaveLength(1); expect(vault().items[0]).toMatchObject({handle,name:'ads@example.com',password:'كلمة-Second-5403',label:'حساب الإعلانات'});
 await turn(page,{action:'fill',handle},'I signed in again.'); expect(vault().filled).toEqual([handle,handle]);
 // Remove, after a question that names the site and says what it does not do.
 await page.goto(address); const remove=page.getByRole('button',{name:'Remove the sign-in ads@example.com for shop.example'});
 await remove.focus(); await press(page,'Enter'); const asked=page.getByRole('group',{name:'Remove the sign-in ads@example.com for shop.example'});
 await expect(asked).toContainText('Remove the sign-in ads@example.com for shop.example?'); await expect(asked).toContainText('This does not sign the Agents’ browser out of shop.example');
 await press(page,'Tab','Tab'); await expect(asked.getByRole('button',{name:'Remove'})).toBeFocused(); expect(vault().items).toHaveLength(1); await press(page,'Enter');
 await expect(page.getByText('No sign-in is saved yet.')).toBeVisible(); await expect(page.locator('#si-list')).toBeFocused(); expect(vault().items).toEqual([]);
 await turn(page,{action:'fill',handle},'It is not there.'); expect(vault().filled).toHaveLength(2);
 // Who did what for which site, and nowhere what was typed.
 expect(await laneRowsAsync(`select actor_id,action,details->>'site' site,(select count(*)::int from jsonb_object_keys(details)) facts from public.company_log where source='sign_in' order by id`))
  .toEqual(['sign_in_added','sign_in_changed','sign_in_removed'].map(action=>({actor_id:omar,action,site:'https://shop.example',facts:2})));
 await page.goto('/c/rs-learning/log'); await expect(page.getByText(/removed a saved sign-in for/).first()).toBeVisible();
 expect(answers.length).toBeGreaterThan(5);
 for(const typed of ['First-5403','Second-5403']) { expect(answers.join('\n')).not.toContain(typed); expect(await kept(typed)).toEqual([]);
  expect(await page.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]))).not.toContain(typed); }
});

test('a sign-in saved in a chat shows here, and two for one site are told apart, changed and removed alone',async({page})=>{
 test.setTimeout(90000);
 vault().page='https://shop.example';
 await signIn(page,'omar@example.com','/c/rs-learning/chat'); fake.settings.reply=()=>'Done.';
 const words=page.getByLabel('Message',{exact:true}); await words.fill('CALL browser_vault {"action":"save_login"}\nREPLY Done.'); await words.press('Enter');
 const box=page.locator('.app-box[data-box=sign-in]').last(); await box.getByLabel('Email or username').fill('ads@example.com'); await box.getByLabel('Password',{exact:true}).fill('kept-5403'); await box.getByRole('button',{name:'Save and sign in'}).click();
 await expect(box.getByRole('status')).toHaveText('Saved',{timeout:20000});
 vault().items.push({...shop,handle:'vault_two',name:'finance@example.com',password:'other-5403'});
 await page.goto(address); await expect(rows(page)).toHaveCount(2);
 await expect(rows(page).nth(0)).toContainText('ads@example.com'); await expect(rows(page).nth(1)).toContainText('finance@example.com');
 const second=rows(page).nth(1);
 // The Agents see a site and a name alone, so one cannot be given the other's.
 await second.getByRole('button',{name:/^Change/}).click(); await second.getByLabel('New email or username').fill('ads@example.com'); await second.getByRole('button',{name:'Save'}).click();
 await expect(second.getByRole('alert')).toHaveText('A sign-in with this name is saved for this site already. Change that one instead.');
 await second.getByLabel('New email or username').fill('accounts@example.com'); await second.getByRole('button',{name:'Save'}).click();
 await expect(page.getByText('accounts@example.com')).toBeVisible();
 expect(vault().items.map(({name,password})=>[name,password])).toEqual([['ads@example.com','kept-5403'],['accounts@example.com','other-5403']]);
 const first=rows(page).filter({hasText:'ads@example.com'}); await first.getByRole('button',{name:/^Remove/}).click(); await first.locator('.danger-confirm').getByRole('button',{name:'Remove'}).click();
 await expect(rows(page)).toHaveCount(1); expect(vault().items.map(item=>item.name)).toEqual(['accounts@example.com']);
});

test('no other Role sees the list or reaches it, nor does an Administrator of another Company',async({page,browser})=>{
 test.setTimeout(120000);
 vault().items=[{...shop}]; await signIn(page,'manager@example.com',address);
 await expect(page.locator('#sov-refused')).toContainText('Saved sign-ins'); await expect(page.locator('#si-list')).toHaveCount(0);
 const direct=async(who:Page,at:string)=>{
  const headers={origin:new URL(who.url()).origin}; const statuses:number[]=[];
  const read=await who.request.get(`/api/settings-parts?company=${at}&part=savedSignIns`); statuses.push(read.status()); expect(await read.text()).not.toContain('ads@example.com');
  for(const body of [{intent:'add',site:'https://b.example',name:'x',password:'refused-5403'},{intent:'change',id:shop.handle,revision:0,password:'refused-5403'},{intent:'remove',id:shop.handle}])
   { const answer=await who.request.post(route,{headers,data:{company:at,...body}}); statuses.push(answer.status()); expect(await answer.text()).not.toContain('refused-5403'); }
  return statuses;
 };
 try {
  for(const role of ['manager','contributor','viewer']) {
   await laneRunAsync(`update public.members set role='${role}' where company_id='${company}' and person_id='${manager}';`);
   expect(await direct(page,company),role).toEqual([403,403,403,403]);
  }
  // The same person, an Administrator of the other Company alone.
  await laneRunAsync(`update public.members set removed_at=now() where company_id='${company}' and person_id='${manager}';
   insert into public.members(company_id,person_id,role) values ('${aleem}','${manager}','owner') on conflict (company_id,person_id) do update set role='owner',removed_at=null;`);
  expect((await direct(page,company)).every(status=>status===403||status===404)).toBe(true);
 } finally { await laneRunAsync(`update public.members set role='manager',removed_at=null where company_id='${company}' and person_id='${manager}'; update public.members set removed_at=now() where company_id='${aleem}' and person_id='${manager}';`); }
 const out=await browser.newContext(); expect((await out.request.post(new URL(route,page.url()).href,{data:{company,intent:'remove',id:shop.handle}})).status()).toBe(401); await out.close();
 expect(vault().items).toEqual([shop]);
});

test('a request that is not this page\'s, or lacks what it needs, is refused and nothing is written',async({page})=>{
 vault().items=[{...shop}]; await signIn(page,'omar@example.com',address); await expect(rows(page)).toHaveCount(1);
 const headers={origin:new URL(page.url()).origin}; const post=async(data:object,more:object={})=>{ const answer=await page.request.post(route,{headers:{...headers,...more},data:{company,...data}}); expect(await answer.text()).not.toMatch(/typed-5403|ads@example/); return answer.status(); };
 expect(await post({intent:'remove',id:shop.handle},{origin:'https://evil.example'})).toBe(403);
 for(const wrong of [{},{intent:'show',id:shop.handle},{intent:'remove'},{intent:'change',id:shop.handle,password:'x'},{intent:'change',id:shop.handle,revision:0},{intent:'change',id:shop.handle,revision:0,name:['x']},
  {intent:'add',site:'shop',name:'x',password:'typed-5403'},{intent:'add',site:'https://b.example',name:'x'},{intent:'add',site:'https://b.example',name:'x\ny',password:'typed-5403'}]) expect(await post(wrong),JSON.stringify(wrong)).toBe(400);
 expect(await post({intent:'remove',id:'gone'})).toBe(409); expect(await post({intent:'change',id:shop.handle,revision:9,password:'typed-5403'})).toBe(409);
 expect(await post({intent:'add',site:'https://shop.example/x',name:'ads@example.com',password:'typed-5403'})).toBe(409);
 vault().unopened=true; expect(await post({intent:'add',site:'https://b.example',name:'x',password:'typed-5403'})).toBe(409); vault().unopened=false;
 expect(await kept('typed-5403')).toEqual([]);
 expect(vault().items).toEqual([shop]);
});

test('at 390 px a 60-character site and Arabic names fit, and a vault that cannot be opened says so and offers nothing to add',async({page})=>{
 test.setTimeout(90000);
 const host=`${'accounts-and-orders-of-the-shop-in-cairo-and-alexandria'.slice(0,52)}.example`; expect(host).toHaveLength(60);
 vault().items=[{...shop,origin:`https://${host}`,name:'عمر عبد الرحمن',label:'حساب المتجر'},{...shop,handle:'vault_two'}];
 await page.setViewportSize({width:390,height:844}); await signIn(page,'omar@example.com',address);
 await expect(rows(page)).toHaveCount(2);
 const long=rows(page).filter({hasText:host});
 const fits=()=>page.locator('#si-list').evaluate(element=>[element,...element.querySelectorAll('*')].every(each=>{ const {left,right}=each.getBoundingClientRect(); return left>=0&&right<=innerWidth; })&&document.documentElement.scrollWidth<=innerWidth);
 expect(await fits()).toBe(true);
 await long.getByRole('button',{name:/^Remove/}).click(); await expect(long.locator('.danger-confirm')).toContainText(host); expect(await fits()).toBe(true);
 await long.getByRole('button',{name:/^Change/}).click(); expect(await fits()).toBe(true);
 const name=long.getByLabel('New email or username'); await name.fill('عمر'); expect(await name.evaluate(input=>getComputedStyle(input).direction)).toBe('rtl');
 await page.getByLabel('Site address').fill(`https://${host}/sign-in`); await expect(page.locator('#si-new-works')).toHaveText(`Works on ${host} only.`);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 vault().unopened=true; await page.reload();
 await expect(page.getByText('the Engine cannot open them')).toBeVisible(); await expect(page.getByText('No sign-in is saved yet.')).toHaveCount(0);
 await expect(page.locator('#si-new')).toHaveCount(0); await expect(rows(page)).toHaveCount(0);
 // It opens again: the page asks by itself, and nothing was lost.
 vault().unopened=false; await expect(rows(page)).toHaveCount(2,{timeout:20000});
});
