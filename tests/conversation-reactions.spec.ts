import { test, expect, freshSeed, laneRowsAsync, type Page } from './fresh-seed';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1492: reactions on a message of a private Conversation whose Turns run on the Engine's socket. The person reacts to
// their Agent's reply with one of the six, replaces it, takes it off, and finds it again after a reload: the Engine keeps
// it on the reply's own row (docs/engine-probes/message-reactions.md), which the fake Engine here keeps as the probe
// recorded. The Agent's own reaction, which the Engine keeps on the person's message, shows with its face and cannot
// be pressed. Another Member cannot react in someone else's Conversation, and a Company whose Turns are not on the socket
// shows what the Engine keeps and offers no React. No step waits a fixed time.
// Every read and write of the database here leaves this worker free: the fake Engine answers from its own process, and a
// blocking call while the page has a request open to it starves that request (#1752, as #1229 and #1404).
const query=(sql:string)=>promisify(execFile)('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`update public.people set language='en' where id in ('${omar}','${contributor}')`);
 await query(`do $$ begin
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}');
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type Row={id:number,role:string,content:string,display_metadata?:{reactions?:{emoji:string,author:string}[]}};
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const rowsOf=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation)) as {messages:Row[]}).messages;
const replyRow=async(conversation:string)=>(await rowsOf(conversation)).findLast(row=>row.role==='assistant'&&!!row.content)!;
const held=(row:Row)=>(row.display_metadata?.reactions??[]).map(({emoji,author})=>`${author} ${emoji}`);
const fresh=async()=>{
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 return conversation;
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
// A Conversation with one Turn ended, its reply on the page.
async function answered(page:Page) {
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'Write three subject lines.\nREPLY Here are the three subject lines.');
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply).toHaveText(/Here are the three subject lines\./,{timeout:20000});
 // The reply drawn from the session's read, with its row, once the Turn ended.
 await expect(reply.getByRole('button',{name:'React',exact:true})).toBeVisible({timeout:20000});
 return {conversation,reply};
}

test('a person reacts to the reply, replaces it, takes it off, and each is where Hermes keeps it after a reload',async({page})=>{
 test.setTimeout(120000);
 const {conversation,reply}=await answered(page);
 await reply.getByRole('button',{name:'React',exact:true}).click();
 const picker=page.getByRole('group',{name:/^React to Ads’s .* reply$/});
 await expect(picker.getByRole('button')).toHaveText(['Good','Not right','Love it','Done','Looking','Idea']);
 // Esc closes it and gives the focus back to React.
 await page.keyboard.press('Escape');
 await expect(picker).toHaveCount(0);
 await expect(reply.getByRole('button',{name:'React',exact:true})).toBeFocused();
 await reply.getByRole('button',{name:'React',exact:true}).click();
 await picker.getByRole('button',{name:'Good'}).click();
 const mine=reply.getByRole('button',{name:'Your reaction: Good. Press to remove it'});
 await expect(mine).toBeVisible();
 await expect.poll(async()=>held(await replyRow(conversation))).toEqual(['user 👍']);
 await page.reload();
 await expect(mine).toBeVisible({timeout:20000});
 // The picker marks the person's own; another replaces it, one per person.
 await reply.getByRole('button',{name:'React',exact:true}).click();
 await expect(picker.getByRole('button',{name:'Good'})).toHaveAttribute('aria-pressed','true');
 await picker.getByRole('button',{name:'Love it'}).click();
 await expect(reply.getByRole('button',{name:'Your reaction: Love it. Press to remove it'})).toBeVisible();
 await expect.poll(async()=>held(await replyRow(conversation))).toEqual(['user ❤️']);
 // Pressed, the person's own chip takes it off; a reaction starts no Turn.
 await reply.getByRole('button',{name:'Your reaction: Love it. Press to remove it'}).click();
 await expect(reply.locator('[data-reactions]')).toHaveCount(0);
 await expect.poll(async()=>held(await replyRow(conversation))).toEqual([]);
 await page.reload();
 await expect(reply).toHaveText(/Here are the three subject lines\./,{timeout:20000});
 await expect(reply.locator('[data-reactions]')).toHaveCount(0);
 expect((await rowsOf(conversation)).filter(row=>row.role==='user')).toHaveLength(1);
 // The same choice twice in the picker takes it off too.
 await reply.getByRole('button',{name:'React',exact:true}).click();
 await picker.getByRole('button',{name:'Idea'}).click();
 await expect.poll(async()=>held(await replyRow(conversation))).toEqual(['user 💡']);
 await reply.getByRole('button',{name:'React',exact:true}).click();
 await picker.getByRole('button',{name:'Idea'}).click();
 await expect(reply.locator('[data-reactions]')).toHaveCount(0);
 await expect.poll(async()=>held(await replyRow(conversation))).toEqual([]);
 // A choice the Engine refuses goes back to the one it kept, not to the read from before it.
 await reply.getByRole('button',{name:'React',exact:true}).click();
 await picker.getByRole('button',{name:'Good'}).click();
 await expect.poll(async()=>held(await replyRow(conversation))).toEqual(['user 👍']);
 await page.route('**/api/conversations',route=>route.request().method()==='POST'&&route.request().postDataJSON()?.intent==='react'
  ?route.fulfill({status:502,json:{error:'conversationEngineNotReached'}}):route.fallback());
 await reply.getByRole('button',{name:'React',exact:true}).click();
 await picker.getByRole('button',{name:'Love it'}).click();
 await expect(reply.getByRole('button',{name:'Your reaction: Good. Press to remove it'})).toBeVisible();
 await page.unroute('**/api/conversations');
 expect(held(await replyRow(conversation))).toEqual(['user 👍']);
});

test('the Agent\'s own reaction to the person\'s message shows with its face and cannot be pressed, and none is drawn under its reply',async({page})=>{
 test.setTimeout(120000);
 const {conversation,reply}=await answered(page);
 // Where the Engine's own reaction tool writes it: the row, under the Agent's author (the probe's line 1.6).
 const person=(await rowsOf(conversation)).find(row=>row.role==='user')!;
 person.display_metadata={...person.display_metadata,reactions:[{emoji:'👍',author:'agent'}]};
 const answer=await replyRow(conversation);
 answer.display_metadata={...answer.display_metadata,reactions:[{emoji:'💡',author:'user'},{emoji:'👀',author:'agent'}]};
 await page.reload();
 const sent=page.locator('.msg[data-author=person]');
 await expect(sent.getByRole('img',{name:'Ads reacted: Good'})).toBeVisible({timeout:20000});
 await expect(sent.getByRole('button',{name:/reaction/})).toHaveCount(0);
 // An Agent reacts only to the person's message: under its reply only the person's own is drawn.
 await expect(reply.locator('.rx--agent')).toHaveCount(0);
 await expect(reply.getByRole('button',{name:'Your reaction: Idea. Press to remove it'})).toBeVisible();
 // The person's own message offers no React: a reaction is for someone else's words.
 await expect(sent.getByRole('button',{name:'React',exact:true})).toHaveCount(0);
});

test('a choice sent twice, or three times at once, keeps it, and only the Agent\'s reply takes one',async({page})=>{
 test.setTimeout(120000);
 const {conversation,reply}=await answered(page);
 const react=(row:number,reaction:string|null)=>page.evaluate(async body=>{
  const response=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,body:await response.json()};
 },{company,conversation,intent:'react',row,reaction});
 const row=(await replyRow(conversation)).id;
 // A request sent again, or by another tab, names the reaction wanted: the Engine's own takes the same emoji off, so it
 // is not sent twice.
 expect(await react(row,'good')).toEqual({status:200,body:{mine:'good',agent:null}});
 expect(await react(row,'good')).toEqual({status:200,body:{mine:'good',agent:null}});
 expect(held(await replyRow(conversation))).toEqual(['user 👍']);
 // Three at once, from three tabs: each is read and written after the one before, so none takes it off.
 expect(await Promise.all([react(row,'idea'),react(row,'idea'),react(row,'idea')])).toEqual(Array(3).fill({status:200,body:{mine:'idea',agent:null}}));
 expect(held(await replyRow(conversation))).toEqual(['user 💡']);
 expect(await react(row,'good')).toEqual({status:200,body:{mine:'good',agent:null}});
 await page.reload();
 await expect(reply.getByRole('button',{name:'Your reaction: Good. Press to remove it'})).toBeVisible({timeout:20000});
 // The person's own message, though its row is the session's, takes none; nor does a row the session does not have.
 const person=(await rowsOf(conversation)).find(each=>each.role==='user')!;
 expect((await react(person.id,'good')).status).toBe(404);
 expect(held(person)).toEqual([]);
 expect((await react(row+1000,'good')).status).toBe(404);
});

test('another Member cannot react in someone else\'s Conversation',async({page,browser})=>{
 test.setTimeout(120000);
 const {conversation}=await answered(page);
 const row=(await replyRow(conversation)).id;
 const other=await browser.newPage();
 await signIn(other,'reviewer@example.com','/c/rs-learning');
 const refused=await other.evaluate(async body=>(await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).status,
  {company,conversation,intent:'react',row,reaction:'good'});
 expect(refused).toBe(404);
 expect(held(await replyRow(conversation))).toEqual([]);
 await other.close();
});

test('where a Company\'s Turns are not on the socket, what the Engine keeps shows and no React is offered',async({page})=>{
 test.setTimeout(120000);
 const {conversation,reply}=await answered(page);
 const answer=await replyRow(conversation);
 answer.display_metadata={...answer.display_metadata,reactions:[{emoji:'✅',author:'user'}]};
 const person=(await rowsOf(conversation)).find(row=>row.role==='user')!;
 person.display_metadata={...person.display_metadata,reactions:[{emoji:'👍',author:'agent'}]};
 await query(`update public.companies set conversation_socket=false where id='${company}'`);
 try {
  await page.reload();
  await expect(page.locator('.msg[data-author=person]').getByRole('img',{name:'Ads reacted: Good'})).toBeVisible({timeout:20000});
  // The person's own is drawn as it is kept, and cannot be pressed.
  await expect(reply.getByRole('img',{name:'Your reaction: Done'})).toBeVisible();
  await expect(reply.locator('[data-mine]')).toHaveCount(0);
  await expect(reply.getByRole('button',{name:'React',exact:true})).toHaveCount(0);
 } finally { await query(`update public.companies set conversation_socket=true where id='${company}'`); }
});
