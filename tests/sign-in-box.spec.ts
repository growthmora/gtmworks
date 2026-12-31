import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { newVault } from './fake-hermes-socket/vault.mjs';
import { laneHermes } from './lane-hermes';
import { serverLogOf } from './lane.mjs';
import { signIn } from './sign-in';

// #5402 (ADR 0098): the box an Agent puts in a chat for a sign-in or a one-time code, in a private Conversation and in an Agent's Team
// chat. The fake Engine plays Hermes's own requests with gtmworks's plugin beside them, as docs/engine-probes/vault.md recorded them
// (tests/fake-hermes-socket/vault.mjs): the Turn waits on the box, and what a person typed is in the fake's vault alone.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`; const agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const vault=()=>fake.settings.chat.vault;
const chats={private:'/c/pq-learning/chat',team:`/c/pq-learning/team/${agent}`} as const; type Kind=keyof typeof chats;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.beforeEach(()=>{ Object.assign(vault(),newVault()); fake.settings.boxes=()=>[]; });

const box=(page:Page)=>page.locator('.app-box[data-box=sign-in]').last();
const reply=(page:Page,text:string)=>page.locator('.msg[data-author=agent]').getByText(text).last();
async function ask(page:Page,kind:Kind,action:'save_login'|'enter_code',says:string) {
 fake.settings.boxes=()=>kind==='team'?[`vault:${action}`]:[]; fake.settings.reply=()=>says;
 const words=page.getByLabel('Message',{exact:true});
 await words.fill(kind==='team'?'Read our orders':`CALL browser_vault {"action":"${action}"}\nREPLY ${says}`); await words.press('Enter');
 await expect(box(page)).toHaveAttribute('data-state','waiting',{timeout:20000});
}
/** Every row of gtmworks's own tables, and all its server wrote, that hold these words. */
const kept=async(words:string)=>[...(await laneRowsAsync<{table_name:string}>(`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
  and position('${words}' in query_to_xml(format('select * from public.%I',table_name),true,false,'')::text)>0`)).map(row=>row.table_name),
 ...(await readFile(serverLogOf(),'utf8')).includes(words)?['the server\'s log']:[]];

for(const kind of ['private','team'] as const) {
 test(`in a ${kind} chat an Administrator saves a sign-in with the keyboard alone, the same reply carries on, and what was typed is kept by the Engine's vault only`,async({page})=>{
  test.setTimeout(120000);
  const password='hasło-Secret-5402'; const sent:string[]=[];
  await signIn(page,'omar@example.com',chats[kind]);
  page.on('request',request=>{ if((request.postData()??'').includes('Secret-5402')||request.url().includes('Secret-5402')) sent.push(new URL(request.url()).pathname); });
  await ask(page,kind,'save_login','Three orders came today.');
  const asked=page.getByRole('region',{name:'Sign-in for shop.example'}).last();
  await expect(asked).toContainText('Kept for the Company. All its Agents can use it, on this site only.');
  await expect(asked).toContainText('An Agent can read the password when it uses it.');
  const name=asked.getByLabel('Email or username'); const secret=asked.getByLabel('Password',{exact:true}); const show=asked.getByRole('button',{name:'Show password'});
  // What a password manager finds the fields by.
  await expect(name).toHaveAttribute('autocomplete','username'); await expect(secret).toHaveAttribute('autocomplete','current-password');
  await name.focus(); await page.keyboard.press('Enter');
  await expect(asked.getByRole('alert')).toHaveText('Enter the email or username, and the password.');
  await page.keyboard.insertText('owner@example.com'); await expect(asked.getByRole('alert')).toHaveCount(0); await page.keyboard.press('Tab'); await expect(secret).toBeFocused();
  // Pasted, and hidden until its person shows it.
  await page.keyboard.insertText(password); await expect(secret).toHaveAttribute('type','password');
  await page.keyboard.press('Tab'); await expect(show).toBeFocused(); await page.keyboard.press('Space');
  await expect(secret).toHaveAttribute('type','text'); await expect(show).toHaveAttribute('aria-pressed','true'); await page.keyboard.press('Space');
  await expect(secret).toHaveAttribute('type','password');
  if(kind==='private') await page.screenshot({path:'test-results/screenshots/sign-in-box-login.png'});
  await page.keyboard.press('Tab'); await expect(asked.getByRole('button',{name:'Save and sign in'})).toBeFocused(); await page.keyboard.press('Enter');
  await expect(box(page).getByRole('status')).toHaveText('Saved',{timeout:20000});
  await expect(reply(page,'Three orders came today.')).toBeVisible({timeout:20000});
  expect(vault().items.map(({origin,name,password})=>[origin,name,password])).toEqual([['https://shop.example','owner@example.com',password]]);
  expect(vault().filled).toHaveLength(1);
  expect(sent).toEqual(['/api/sign-in-box']);
  expect(await page.content()).not.toContain('Secret-5402');
  expect(await page.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]))).not.toContain('Secret-5402');
  expect(JSON.stringify([...fake.settings.sessions.values()])).not.toContain('Secret-5402');
  expect(await kept('Secret-5402')).toEqual([]);
  expect(await laneRowsAsync(`select actor_id,agent_id,details->>'site' site,(select count(*)::int from jsonb_object_keys(details)) facts from public.company_log where source='sign_in' order by created_at desc limit 1`))
   .toEqual([{actor_id:omar,agent_id:agent,site:'https://shop.example',facts:3}]);
  // Nobody wrote a message for it, and the chat opened again says how the box ended, once.
  const boxes=page.locator('.app-box[data-box=sign-in]'); await expect(boxes).toHaveCount(1);
  await page.reload(); await expect(boxes).toHaveCount(1); await expect(boxes).toContainText('Saved'); await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 });

 test(`in a ${kind} chat only an Administrator may save a sign-in: a Manager is told who can, is refused by the server, and lets the Agent go on without it`,async({page})=>{
  test.setTimeout(120000);
  await signIn(page,'manager@example.com',chats[kind]);
  let at:Record<string,string>={}; page.on('request',request=>{ const url=new URL(request.url()); if(url.pathname==='/api/sign-in-box'&&request.method()==='GET') at=Object.fromEntries(url.searchParams); });
  await ask(page,kind,'save_login','I did the rest.');
  await expect(box(page)).toContainText('Omar can give it.'); await expect(box(page).getByRole('textbox')).toHaveCount(0);
  await expect(box(page).getByRole('button')).toHaveText(['Not now']);
  const headers={origin:new URL(page.url()).origin}; const data={...at,name:'owner@example.com',password:'refused-5402'};
  expect(at.request).toMatch(/^srq-/);
  // The Role is read at the press, so the same person is refused in each of the three.
  try {
   for(const role of ['viewer','contributor','manager']) {
    await laneRunAsync(`update public.members set role='${role}' where company_id='${company}' and person_id='${manager}';`);
    expect((await page.request.post('/api/sign-in-box',{headers,data})).status(),role).toBe(403);
   }
  } finally { await laneRunAsync(`update public.members set role='manager' where company_id='${company}' and person_id='${manager}';`); }
  for(const wrong of [{...data,password:undefined,name:undefined},{...data,skip:true},{...data,request:'../x'},{...at,code:'428193'}]) expect((await page.request.post('/api/sign-in-box',{headers,data:wrong})).status()).toBe(400);
  expect(vault().items).toEqual([]);
  await box(page).getByRole('button',{name:'Not now'}).click();
  await expect(reply(page,'I did the rest.')).toBeVisible({timeout:20000});
  await expect(box(page)).toContainText('Not given. Mona carries on without it.'); await expect(box(page).getByRole('button')).toHaveCount(0);
  expect((await page.request.post('/api/sign-in-box',{headers,data:{...at,skip:true}})).status()).toBe(409);
  await page.reload(); await expect(box(page)).toContainText('Not given. Mona carries on without it.');
 });

 test(`in a ${kind} chat whoever sent the message gives the one-time code, and it is kept nowhere`,async({page,browser})=>{
  test.setTimeout(120000);
  await signIn(page,'manager@example.com',chats[kind]);
  let at:Record<string,string>={}; page.on('request',request=>{ const url=new URL(request.url()); if(url.pathname==='/api/sign-in-box'&&request.method()==='GET') at=Object.fromEntries(url.searchParams); });
  await ask(page,kind,'enter_code','You are signed in.');
  const code=box(page).getByLabel('Code'); await expect(code).toHaveAttribute('autocomplete','one-time-code');
  await expect(box(page)).toContainText('One-time code for shop.example'); await expect(box(page)).toContainText('Used once and not kept.');
  // Everyone else: another Member of the Team chat, a Viewer, and a private Conversation's stranger.
  for(const [email,role] of [['reviewer@example.com','contributor'],['viewer@example.com','viewer']] as const) {
   const other=await browser.newContext(); const theirs=await other.newPage(); await signIn(theirs,email,chats.team);
   const refused=await theirs.request.post('/api/sign-in-box',{headers:{origin:new URL(page.url()).origin},data:{...at,code:'000000'}});
   expect(refused.status(),email).toBe(kind==='private'&&role==='contributor'?404:403);
   if(kind==='team') { await expect(box(theirs)).toContainText('Whoever sent the message can give it, or Omar.',{timeout:20000}); await expect(box(theirs).getByRole('textbox')).toHaveCount(0);
    await expect(box(theirs).getByRole('button')).toHaveCount(role==='viewer'?0:1); }
   await other.close();
  }
  await code.fill('code-428193-5402'); await code.press('Enter');
  await expect(reply(page,'You are signed in.')).toBeVisible({timeout:20000});
  await expect(box(page)).toContainText('Used'); expect(vault().codes).toEqual(['code-428193-5402']);
  expect(JSON.stringify([...fake.settings.sessions.values()])).not.toContain('428193-5402'); expect(await kept('428193-5402')).toEqual([]);
 });

 test(`in a ${kind} chat a box whose time ended says so and sends nothing, at 390 px with a long address`,async({page})=>{
  test.setTimeout(120000);
  const host=`${'accounts-and-orders-of-the-shop-in-cairo-and-alexandria'.slice(0,52)}.example`; expect(host).toHaveLength(60);
  Object.assign(vault(),{page:`https://${host}`,timeout:9000});
  await page.setViewportSize({width:390,height:844});
  await signIn(page,'omar@example.com',chats[kind]); await ask(page,kind,'save_login','I could not sign in.');
  await expect(box(page)).toContainText(host);
  const fits=await box(page).evaluate(element=>[element,...element.querySelectorAll('*')].every(each=>{ const {left,right}=each.getBoundingClientRect(); return left>=0&&right<=innerWidth; })&&document.documentElement.scrollWidth<=innerWidth);
  expect(fits).toBe(true);
  // Arabic reads from the right inside its field, and the box stays as it is.
  const name=box(page).getByLabel('Email or username'); await name.fill('عمر'); expect(await name.evaluate(input=>getComputedStyle(input).direction)).toBe('rtl');
  await page.screenshot({path:`test-results/screenshots/sign-in-box-${kind}-390.png`});
  await expect(box(page)).toContainText('The time for this ended. Ask Mona again to give it.',{timeout:20000}); await expect(box(page).getByRole('textbox')).toHaveCount(0);
  await expect(reply(page,'I could not sign in.')).toBeVisible({timeout:20000}); expect(vault().items).toEqual([]);
  await page.reload(); await expect(box(page)).toContainText('The time for this ended.');
 });
}

test('a box is still there after its tab was closed, and an Engine that starts again asks again or says it stopped',async({page,context})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',chats.private); await ask(page,'private','save_login','I went on.');
 const address=page.url(); const again=await context.newPage(); await page.close(); await again.goto(address);
 await expect(box(again)).toHaveAttribute('data-state','waiting',{timeout:20000});
 await box(again).getByLabel('Email or username').fill('owner@example.com'); await box(again).getByLabel('Password',{exact:true}).fill('late-5402');
 // The Engine takes the Turn up again by itself, so the Agent asks again: a new box, in which nothing is typed yet.
 fake.settings.chat.restart();
 await expect(box(again).getByLabel('Password',{exact:true})).toHaveValue('',{timeout:20000}); expect(vault().items).toEqual([]);
 // One that does not leaves no box, and a line that says why.
 fake.settings.chat.autoContinue=false; fake.settings.chat.restart();
 await expect(again.getByText(/Engine restarted/).first()).toBeVisible({timeout:20000}); await expect(again.locator('.app-box[data-box=sign-in] input')).toHaveCount(0);
 expect(vault().items).toEqual([]); fake.settings.chat.autoContinue=true;
});
