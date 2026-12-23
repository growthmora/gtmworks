import { test, expect, freshSeed, laneRowsAsync, type Page, laneRunAsync as query } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1499: a person steers the Agent while it works, on a private Conversation whose Turns run on the Engine's socket.
// Words sent with Steer while a Turn runs go into that Turn with the Engine's own steer: they wait faded at the end of
// the Turn, land after the Step the Agent was on, and the reply answers them; the Conversation shows them as the
// person's own message where they landed, after a reload too, as the Engine keeps them (a row of the person's own after
// the tool's answer). A Turn with no Step left to follow answers them as the next Turn. Steer is offered only while a
// Turn runs, and a Member who may not write in the Conversation is refused. The fake Engine (tests/fake-hermes-socket)
// steers as the probe recorded (docs/engine-probes/conversation-socket.md section 2). No step waits a fixed time: a
// Turn is held at its DELAY until the test releases it.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`update public.people set language='en' where id='${omar}'`);
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type LiveChat={stored:string,live:string,running:boolean};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored)!;
// A Turn's one reply, once it ended: its Stop gone first, since the live row can hold the streamed reply before the end
// (app/run-activity.tsx) and a reply drawn twice at the end must be seen; then exactly one Agent row, holding the reply.
// Under a disorderly Engine the session's read can draw the reply a moment before the end line takes the live row away
// (#3153); the array form waits for the count of rows as well as their words, where a single locator over two rows fails
// strict mode at once.
async function repliedOnce(page:Page,words:RegExp) {
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]')).toHaveText([words],{timeout:20000});
}
// The fake Engine answers from this worker's own process: a read of the row that blocks the worker starves its answer,
// and the Turn then never reads as running (#1229, #1404). Every read while the page or the fake may be serving is async.
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const running=async(conversation:string)=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } };
const fresh=async()=>{
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
// A press before React hydrated the server-drawn box starts no Turn (#1946 cause B).
const send=async(page:Page,text:string)=>{ await box(page).fill(text); await box(page).press('Enter'); };
const steerButton=(page:Page)=>page.getByRole('button',{name:/^Steer Ads: /});
// The thread's messages in order: who wrote each, a steer marked, and its first words.
const thread=(page:Page)=>page.locator('.msg').evaluateAll(items=>items.map(item=>{
 const author=item.getAttribute('data-author');
 const steer=item.classList.contains('steer-in')?' steer':'';
 const words=(item.querySelector('.bubble')?.textContent??'').trim().split('\n')[0];
 return `${author}${steer}${words?` ${words}`:''}`;
}));
// A Conversation of Omar's whose first Turn runs, held at its DELAY.
async function working(page:Page,text:string) {
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,text);
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(true);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 return conversation;
}

test('a steer during a Turn that calls a tool lands after the current Step, the reply answers it, and it stays there after a reload',async({page})=>{
 test.setTimeout(120000);
 const conversation=await working(page,'Write the ad copy.\nDELAY 30\nCALL skills_list {}\nREPLY never seen');
 // Steer is offered once the box has words, beside Send.
 await expect(steerButton(page)).toHaveCount(0);
 await box(page).fill('Make it shorter.\nREPLY Shorter copy, as asked.');
 await steerButton(page).click();
 // It waits at the end of the Turn, faded, until the Step the Agent is on ends; the box is empty again.
 const steer=page.locator('.steer-in');
 await expect(steer).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await expect(steer).toContainText('Steering · lands after this step');
 await expect(steer).toContainText('Make it shorter.');
 await expect(box(page)).toHaveValue('');
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 // The reply answers the steer; the steer is the person's own message after the Step, before the reply.
 const reply=page.locator('.msg[data-author=agent]').last();
 await expect(reply).toContainText('Shorter copy, as asked.',{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'never seen'})).toHaveCount(0);
 const order=['person Write the ad copy.','agent','person steer Make it shorter.','agent Shorter copy, as asked.'];
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(order);
 await expect(page.locator('.steer-in')).toContainText('Steer');
 await expect(page.locator('.steer-in.is-pending')).toHaveCount(0);
 // The Engine keeps it as the person's row after the tool's answer: the same place after a reload.
 const kept=(fake.settings.sessions.get(await storedOf(conversation)) as {messages:{role:string,content:string,display_kind?:string}[]}).messages;
 expect(kept.filter(row=>row.role==='user').map(row=>row.display_kind??'message')).toEqual(['message','steer']);
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Shorter copy, as asked.',{timeout:20000});
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(order);
 await expect(page.locator('.steer-in')).toHaveCount(1);
 await expect(steerButton(page)).toHaveCount(0);
});

test('a steer during a Turn with no tool call, sent with Ctrl+Enter, is answered as the next Turn',async({page})=>{
 test.setTimeout(120000);
 const conversation=await working(page,'Name the campaign.\nDELAY 30\nREPLY Spring launch.');
 await box(page).fill('Make it about summer instead.\nREPLY Summer launch.');
 await box(page).press('Control+Enter');
 await expect(page.locator('.steer-in')).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await expect(box(page)).toHaveValue('');
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 // The Turn ends with its own reply, then the steer runs as the next Turn, drawn as the person's message.
 const order=['person Name the campaign.','agent Spring launch.','person Make it about summer instead.','agent Summer launch.'];
 await expect.poll(()=>thread(page),{timeout:30000}).toEqual(order);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 await page.reload();
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(order);
});

test('a steer whose answers are lost on the network is given to the Agent once, however often it is asked',async({page})=>{
 test.setTimeout(120000);
 const conversation=await working(page,'Write the ad copy.\nDELAY 30\nCALL skills_list {}\nREPLY never seen');
 // The server takes each asking, and the page never hears so: its three tries, then the person's own press.
 let lost=3; const keys:unknown[]=[];
 await page.route('**/api/conversations',async route=>{
  const body=route.request().method()==='POST'?route.request().postDataJSON() as {intent?:string,sendKey?:string}:null;
  if(body?.intent!=='steer') return route.fallback();
  keys.push(body.sendKey);
  const answer=await route.fetch();
  return lost-->0?route.abort('connectionreset'):route.fulfill({response:answer});
 });
 await box(page).fill('Make it shorter.\nREPLY Shorter copy, as asked.');
 await steerButton(page).click();
 await expect(page.getByText(/^The answer was lost, so the agent may have these words\./)).toBeVisible({timeout:20000});
 await steerButton(page).click();
 await expect(box(page)).toHaveValue('',{timeout:20000});
 expect(keys.length).toBe(4); expect(new Set(keys).size).toBe(1);
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Shorter copy, as asked.',{timeout:20000});
 const kept=(fake.settings.sessions.get(await storedOf(conversation)) as {messages:{role:string,display_kind?:string}[]}).messages;
 expect(kept.filter(row=>row.role==='user').map(row=>row.display_kind??'message')).toEqual(['message','steer']);
});

test('Steer is not offered when no Turn runs, and a steer naming no running Turn is refused',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'REPLY Done at once.');
 await repliedOnce(page,/Done at once\./);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 await box(page).fill('Words with no Turn to steer.');
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();
 await expect(steerButton(page)).toHaveCount(0);
 const refused=await page.request.post('/api/conversations',{data:{company,conversation,run:'t-none',intent:'steer',text:'Too late.'}});
 expect(refused.status()).toBe(409);
 expect((await refused.json()).error).toBe('steerNotRunning');
});

test('a Member who may not write in the Conversation is refused a steer',async({page,browser})=>{
 test.setTimeout(120000);
 const conversation=await working(page,'DELAY 30\nREPLY mine');
 // Another Member of the Company does not reach someone else's Conversation; a Viewer writes in none.
 for(const [who,status] of [['reviewer@example.com',404],['viewer@example.com',403]] as const) {
  const other=await browser.newPage();
  await signIn(other,who,'/c/rs-learning');
  const steered=await other.request.post('/api/conversations',{data:{company,conversation,run:'t-anything',intent:'steer',text:'REPLY not theirs'}});
  expect(steered.status(),who).toBe(status);
  await other.close();
 }
 // The person's own steer naming a Turn that is not the running one is refused too.
 const wrong=await page.request.post('/api/conversations',{data:{company,conversation,run:'t-anything',intent:'steer',text:'REPLY wrong Turn'}});
 expect(wrong.status()).toBe(409);
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await repliedOnce(page,/mine/);
 const kept=(fake.settings.sessions.get(await storedOf(conversation)) as {messages:{role:string,content:string}[]}).messages;
 expect(kept.some(row=>/not theirs|wrong Turn/.test(row.content))).toBe(false);
 await expect(page.locator('.steer-in')).toHaveCount(0);
});

test('a steer that has not landed when the person stops the Turn goes back into the box (#1837)',async({page})=>{
 test.setTimeout(120000);
 const conversation=await working(page,'Plan the week.\nDELAY 30\nCALL skills_list {}\nREPLY never seen');
 await box(page).fill('Only Monday.\nREPLY never steered');
 await steerButton(page).click();
 await expect(page.locator('.steer-in')).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await expect(box(page)).toHaveValue('');
 await page.getByRole('button',{name:'Stop Ads'}).click();
 // The Engine's stop clears the steer: its words come back to the box once Stop is done, and nothing is sent.
 await expect(box(page)).toHaveValue('Only Monday.\nREPLY never steered',{timeout:20000});
 await expect(page.locator('.steer-in')).toHaveCount(0);
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
 const kept=(fake.settings.sessions.get(await storedOf(conversation)) as {messages:{content:string}[]}).messages;
 expect(kept.some(row=>row.content.includes('never steered'))).toBe(false);
});

test('a steer stopped from another tab before its answer came goes back into the box that sent it (#1847)',async({page,browser})=>{
 test.setTimeout(120000);
 const conversation=await working(page,'Plan the month.\nDELAY 30\nCALL skills_list {}\nREPLY never seen');
 const other=await browser.newPage();
 await signIn(other,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(other.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 // The Engine takes the steer but its answer is held: a Stop from the other tab lets it go before this page hears its name.
 let answer=()=>{}; fake.settings.chat.steerTakenLate=(later:()=>void)=>{ answer=later; };
 await box(page).fill('Only the first week.\nREPLY never steered');
 await steerButton(page).click();
 await expect.poll(()=>fake.settings.chat.steerTakenLate,{timeout:20000}).toBeNull();
 await other.getByRole('button',{name:'Stop Ads'}).click();
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
 await expect(other.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 // This page has read the Turn's end, and the steer let go with it, before its answer comes.
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 answer();
 // The page that sent it knows it once the answer comes, and its words come back; the other tab's box stays empty.
 await expect(box(page)).toHaveAttribute('aria-busy','false',{timeout:20000});
 await expect(box(page)).toHaveValue('Only the first week.\nREPLY never steered',{timeout:20000});
 await expect(page.locator('.steer-in')).toHaveCount(0);
 await expect(box(other)).toHaveValue('');
 const kept=(fake.settings.sessions.get(await storedOf(conversation)) as {messages:{content:string}[]}).messages;
 expect(kept.some(row=>row.content.includes('never steered'))).toBe(false);
 await other.close();
});

test('a steer the Engine refuses after its Turn carried it on leaves no message and no failure (#1847)',async({page})=>{
 test.setTimeout(120000);
 const conversation=await working(page,'Name the product.\nDELAY 30\nREPLY Lumen.');
 // The Engine's answer to the steer is decided only when the test lets it go: after the Turn ended, it refuses it.
 let answer=()=>{}; fake.settings.chat.steerLater=(later:()=>void)=>{ answer=later; };
 await box(page).fill('Make it shorter.\nREPLY never steered');
 await steerButton(page).click();
 await expect.poll(()=>fake.settings.chat.steerLater,{timeout:20000}).toBeNull();
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 // The Turn ends with its reply; the steer, carried on as the next Turn, is drawn as the person's message. The carried
 // Turn draws its own working row after the reply, so "Lumen." is the last agent message only for a moment (#1946).
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Lumen.'})).toHaveCount(1,{timeout:20000});
 await expect.poll(async()=>(await thread(page)).slice(0,3),{timeout:20000}).toEqual(['person Name the product.','agent Lumen.','person Make it shorter.']);
 answer();
 // Refused, that Turn never began: its message goes, no failure is shown, and the words stay in the box.
 await expect(box(page)).toHaveAttribute('aria-busy','false',{timeout:20000});
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(['person Name the product.','agent Lumen.']);
 await expect(box(page)).toHaveValue('Make it shorter.\nREPLY never steered');
 await expect(page.locator('[data-outcome=cut], [data-outcome=lost], [data-outcome=no-reply]')).toHaveCount(0);
 await page.reload();
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(['person Name the product.','agent Lumen.']);
});
