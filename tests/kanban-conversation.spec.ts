import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import { kanbanWake } from './fake-hermes.mjs';

// Spec #831 (#844, covering #470): an Agent in a Conversation makes Cards with the Engine's own Kanban tool, for another
// Agent of its Company. Since #883 a Conversation is its Agent's Engine session, and since #1511 its message is a Turn on
// the Engine's chat socket that carries no brief of gtmworks's: the fake model calls kanban_create as the message's own
// `CALL` line says (tests/fake-hermes-socket.mjs), given to that Agent's profile as the real Engine's did in the install
// proof (docs/engine-probes/kanban-board.md, sections 4, 5 and 8). The
// Conversation shows one row under the reply, drawn from the step the Engine reported for the call, that names the Card
// and its Agent and opens it over the board; gtmworks keeps nothing for it and makes no Handover. When the Card is done
// the Engine wakes the session that made it with the result, so the Conversation's next Turn, on that same session, holds it.
// RS Learning: Lead, the main Agent, and Ads, made from the meta role on a profile of its own, seen by the Contributor,
// the Manager and the Viewer as well as the Owner.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const id=(n:number)=>`6b000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [lead,ads]=[1,2].map(id);
const adsProfile=`ag-${ads.replaceAll('-','')}`;
const [manager,contributor,viewer]=['20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004'];
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const name of [profile,adsProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:profileConfig(name),credentials:{}});
 // The Engine's own kanban_create on a Turn (tools/kanban_tools.py _handle_create): the Card is made by the Turn's profile
 // and subscribes the session it was made from, which the notifier wakes when it is done.
 fake.settings.chat.tools.set('kanban_create',{run:(args:{title:string,body?:string,assignee:string},{stored,live})=>{
  const kanban=fake.settings.kanban;
  const task=kanban.create({title:args.title,body:args.body??null,assignee:args.assignee});
  Object.assign(task,{created_by:fake.settings.chat.live.get(live)?.profile,session_id:stored});
  kanban.subscribe(task.id,stored);
  return {ok:true,task_id:task.id,status:task.status,workspace_kind:'scratch',workspace_path:null,project_id:null,gated:false,subscribed:true};
 }});
 query(`update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','${manager}','${contributor}','${viewer}')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  query(`do $$ begin
   set local session_replication_role=replica;
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile,template) values
    ('${lead}','${company}','${id(4)}','Lead',true,'${profile}',null),
    ('${ads}','${company}','${id(5)}','Ads',false,'${adsProfile}','meta');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.company_profile_keepers(company_id,agent_id) values ('${company}','${lead}') on conflict (company_id) do update set agent_id=excluded.agent_id;
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}');
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${ads}'),('${company}','${contributor}','${ads}'),('${company}','${viewer}','${ads}') on conflict do nothing;
   set local session_replication_role=origin;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const send=async(page:Page,text:string)=>{
 const box=page.getByLabel('Message',{exact:true});
 await box.fill(text);
 await box.press('Enter');
};
const cardRow=(page:Page)=>page.locator('.turns [data-kind="card"]');
const madeBy=(title:string)=>fake.settings.kanban.tasks.filter(task=>task.title===title);
const handovers=()=>rows(`select count(*)::int as n from public.agent_handovers where company_id='${company}'`)[0].n;
// The person's ask, with the fake model's call of kanban_create for Ads' profile and its reply (#1511).
const giveAds=(words:string)=>`${words}\nCALL kanban_create ${JSON.stringify({title:'Plan the March ads',body:words,assignee:adsProfile})}\nREPLY Ads has the March plan.`;
const storedOf=(conversation:string)=>String(rows(`select hermes_session_id from public.conversations where id='${conversation}'`)[0].hermes_session_id);

test('asked to give Ads a job, the main Agent makes a Card for Ads; the Conversation shows one row that opens it, and every Member sees the Card on the board',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 await page.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
 await send(page,giveAds('Give Ads the March plan'));
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText('Ads has the March plan.',{timeout:30000});
 // The Turn's model made the Card with the Engine's own tool: given to Ads, made by Lead's profile, ready for the dispatcher.
 const [made]=madeBy('Plan the March ads');
 expect(made).toMatchObject({assignee:adsProfile,created_by:profile,status:'ready'});
 // One row under the reply, from the step the Engine reported: the Card and its Agent, and no Handover.
 await expect(cardRow(page)).toHaveText('Task made for Ads · Plan the March adsOpen the task',{timeout:15000});
 await expect(page.locator('.turns [data-handover]')).toHaveCount(0);
 expect(handovers()).toBe(0);
 // Nothing the browser holds names a profile, but for the person's own words, whose call names it.
 expect(await page.evaluate(()=>{ const copy=document.documentElement.cloneNode(true) as HTMLElement; copy.querySelectorAll('.msg[data-author=person]').forEach(each=>each.remove()); return copy.outerHTML; })).not.toContain(adsProfile);
 await page.screenshot({path:test.info().outputPath('card-row.png')});
 // The row opens the Card over the board.
 await cardRow(page).getByRole('link',{name:'Open the task'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/work/kanban\\?card=${made.id}$`));
 await expect(page.getByRole('dialog').getByRole('heading',{level:2})).toHaveText('Plan the March ads');
 // A Card made from a Contributor's Conversation is on the board for every Member, under Planned.
 for(const email of ['omar@example.com','manager@example.com','viewer@example.com']) {
  const other=await browser.newPage();
  try {
   await signIn(other,email,'/c/rs-learning/work/kanban');
   await expect(other.locator(`#board-cols .col[data-column="ready"] [data-card="${made.id}"]`),email).toHaveCount(1);
  } finally { await other.close(); }
 }
});

test('when the Card is done, the Engine tells the session that made it, and the Conversation\'s next Turn there holds its summary',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 await page.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
 await send(page,giveAds('Give Ads the March plan, part two'));
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText('Ads has the March plan.',{timeout:30000});
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 const stored=storedOf(page.url().split('/').at(-1)!);
 const made=madeBy('Plan the March ads').at(-1)!;
 expect(made.session_id,'the Card was made from the Conversation\'s session').toBe(stored);
 // Ads works the Card and ends it with its summary, as the Engine's worker does.
 const kanban=fake.settings.kanban;
 kanban.run(made.id,{profile:adsProfile,status:'done',outcome:'completed',summary:'Three ads for March, EGP 9,000 in all.',ended_at:Math.floor(Date.now()/1000)});
 kanban.move(made.id,'done');
 await send(page,'What came of the March plan?');
 await expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText('Reply to: What came of the March plan?',{timeout:30000});
 // The next Turn ran on that same session, which the notifier's message, with the Card's summary, reached before it.
 const live=[...fake.settings.chat.live.values()].filter(chat=>chat.stored===stored);
 expect(live.find(chat=>chat.prompt==='What came of the March plan?')?.profile).toBe(profile);
 const said=(fake.settings.sessions.get(stored)?.messages??[]).filter(row=>row.role==='user').map(row=>String(row.content));
 const told=said.findIndex(content=>content.startsWith('[kanban]')&&content.includes('Result: Three ads for March, EGP 9,000 in all.'));
 expect(told).toBeGreaterThanOrEqual(0);
 expect(said.indexOf('What came of the March plan?')).toBeGreaterThan(told);
 // The Engine's own turn is not the person's: the Conversation draws their two messages only, also read again whole.
 // Its message is the Engine's line (#2882): the Task, what happened to it and that the board told Lead, the title opening
 // the Task on the board, with Lead's answer to it under it, so that answer has its cause on the screen.
 const drawsNotice=async()=>{
  await expect(page.locator('.msg[data-author=person]')).toHaveCount(2);
  await expect(page.getByText(/\[kanban\]/)).toHaveCount(0);
  const notice=page.locator('li[data-kind=notice]');
  await expect(notice).toHaveText(/The task “Plan the March ads” is done · The Kanban board told Lead/);
  await expect(notice.getByRole('link',{name:'Plan the March ads'})).toHaveAttribute('href',`/c/rs-learning/work/kanban?card=${made.id}`);
  await expect(page.locator('li[data-kind=notice] + .msg[data-author=agent]')).toContainText('Noted.');
 };
 await drawsNotice();
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText('Reply to: What came of the March plan?',{timeout:30000});
 await drawsNotice();
});

// #2882: while the Engine's gateway answers a Task's notice in the Conversation (its own Turn, which this socket is not told
// of), a message the person sends is forwarded to the gateway's queue under an id of the forward's own. The page draws the
// notice over the Agent working on it, the message as waiting its turn, Lead's answer under the notice, and the message once,
// also after a reload.
test('a message sent while the Engine answers a Task\'s notice waits behind it under the notice, and is drawn once',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 await page.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
 await send(page,giveAds('Give Ads the April plan'));
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText('Ads has the March plan.',{timeout:30000});
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 const stored=storedOf(page.url().split('/').at(-1)!);
 const made=madeBy('Plan the March ads').at(-1)!;
 // The Task's worker stops; the Engine writes its notice and runs Lead's answer in its gateway, not on the socket.
 fake.settings.chat.wake(stored,kanbanWake(made,'crashed'));
 const asked='Is the file updated yet?';
 await send(page,asked);
 // The notice is drawn over the Agent working on it, and the message waits its turn under them.
 await expect(page.locator('li[data-kind=notice]')).toHaveText(/The task “Plan the March ads” stopped unexpectedly and will be tried again · The Kanban board told Lead/,{timeout:20000});
 const mine=page.locator('.msg[data-author=person]',{hasText:asked});
 await expect(mine).toHaveCount(1);
 await expect(mine.locator('.queued')).toHaveText('It’ll read this after the current reply');
 await expect(page.locator('.activity')).toContainText('Thinking');
 await page.screenshot({path:test.info().outputPath('waits-behind-the-notice.png')});
 // The gateway's Turn ends with Lead's answer, then the forwarded message runs and is answered: one message, two answers in order.
 fake.settings.chat.wakeEnd(stored,'The task is being tried again; nothing is needed from you.');
 const replies=page.locator('.msg[data-author=agent]:not([data-live])');
 await expect(replies.last()).toContainText(`Reply to: ${asked}`,{timeout:30000});
 await expect(page.locator('li[data-kind=notice] + .msg[data-author=agent]')).toContainText('nothing is needed from you');
 await expect(mine).toHaveCount(1);
 await expect(mine.locator('.queued')).toHaveCount(0);
 await page.reload();
 await expect(replies.last()).toContainText(`Reply to: ${asked}`,{timeout:30000});
 await expect(mine).toHaveCount(1);
 await expect(page.getByText(/\[kanban\]/)).toHaveCount(0);
});

// #3028: a Conversation's session is the dashboard's own (`tui`), so its Task's notice wakes it from the dashboard's poller
// (tui_gateway/session_notifications.py), on the live session gtmworks's socket holds, not in the gateway. While that Turn
// runs the page shows the Agent at work under the notice, and its Stop stops it with the socket's own `session.interrupt`.
// The same once the socket was cut while the session was idle: the page opened again finds the Turn the Engine runs.
test('a Task\'s notice the Engine answers on its own shows the Agent at work, and Stop stops it',async({page})=>{
 test.setTimeout(150000);
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 await page.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
 await send(page,giveAds('Give Ads the May plan'));
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText('Ads has the March plan.',{timeout:30000});
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 const stored=storedOf(page.url().split('/').at(-1)!);
 const made=madeBy('Plan the March ads').at(-1)!;
 const stop=page.getByRole('button',{name:'Stop Lead'});
 const working=page.locator('.activity');
 const stops=async()=>{
  const before=fake.settings.chat.interrupts;
  await expect(working).toBeVisible({timeout:20000});
  await expect(page.locator('li[data-kind=notice]').last()).toHaveText(/The task “Plan the March ads” is done · The Kanban board told Lead/,{timeout:20000});
  await stop.click();
  await expect.poll(()=>fake.settings.chat.interrupts,{timeout:20000}).toBe(before+1);
  await expect(working).toHaveCount(0,{timeout:20000});
  await expect.poll(()=>[...fake.settings.chat.live.values()].some(chat=>chat.stored===stored&&chat.running),{timeout:20000}).toBe(false);
 };
 // The Engine wakes the session while gtmworks's socket holds it.
 expect(fake.settings.chat.notify(stored,kanbanWake(made,'completed'),'DELAY 60\nREPLY Read the notice.')).toBe(true);
 await stops();
 await page.screenshot({path:test.info().outputPath('wake-stopped.png')});
 // The socket is cut while the session is idle, and the Engine wakes it again: the page opened again shows it and stops it.
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await page.goto('/c/rs-learning/home');
 expect(fake.settings.chat.notify(stored,kanbanWake(made,'completed'),'DELAY 60\nREPLY Read the notice again.')).toBe(true);
 await page.goBack();
 await stops();
 await expect(page.getByText('Read the notice')).toHaveCount(0);
});
