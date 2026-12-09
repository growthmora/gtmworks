import { test, expect, freshSeed, laneRowsAsync, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1491: from a reply in their own private Conversation on the Engine's socket, the person branches a new Conversation of
// their own with the same Agent, which starts with the messages up to that reply (the Engine's session.branch, faked in
// tests/fake-hermes-socket.mjs as the probe's section 11 read it). The original stays as it was; each draws where they
// part (design-reference-conversation/6-acting-on-a-message.html). Every step waits on what the page shows, never a time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
// Reads while the fake Engine may be serving go without blocking this process (#1229, #1404).
const list=laneRowsAsync;
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
// The adoption scenario's own Agent, so its Conversation rows never reach the existing test's count under `agent`.
const designer=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
   ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}'),
   ('${designer}','${company}','${randomUUID()}','Designer','Designer',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const freshWith=(agentId:string,agentName:string)=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agentId}','${agentName}',null)`);
 return conversation;
};
const fresh=()=>freshWith(agent,'Ads');
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const replies=(page:Page)=>page.locator('.msg[data-author=agent]');

test('a branch whose row was lost is adopted, and the same press opens the adopted Conversation',async({page})=>{
 test.setTimeout(150000);
 // This scenario has its own Agent, so its rows never reach the existing test's count under `agent`.
 const original=freshWith(designer,'Designer');
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${original}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 // The first send holds the Engine's session on the row; the page can draw its reply before that write lands.
 const sessionOf=async()=>String((await list(`select hermes_session_id from public.conversations where id='${original}'`))[0]?.hermes_session_id??'');
 await expect.poll(sessionOf,{timeout:20000}).not.toBe('');
 const parentSession=await sessionOf();
 // The page draws a reply by the id branchConversation reads back from the session (idOf), not the Engine's row number.
 const reply=Number(await replies(page).nth(0).getAttribute('data-reply'));
 expect(Number.isSafeInteger(reply)).toBe(true);
 // The page chooses the branch id; the test asks with one of its own and keeps it. The batch answer says the new
 // Conversation's id, and its row names the Engine's session.
 const branch=randomUUID();
 const first=await page.request.post('/api/conversations',{data:{company,intent:'branch',conversation:original,reply,branch}});
 const firstBody=await first.text();
 // TEMP (#2302): a refused press names exactly what the route saw, so the flake is read from its own words.
 let firstWhy='';
 if(!first.ok()) {
  const [kept]=await list(`select agent_id,hermes_session_id from public.conversations where id='${original}'`);
  const named=String(kept?.hermes_session_id??'');
  const stored=fake.settings.sessions.get(named);
  const assistants=(stored?.messages??[]).filter((message:{role?:string})=>message.role==='assistant').map((message:{id?:number,message_uid?:string})=>`${message.id}:${message.message_uid??''}`);
  const read=await (await page.request.get(`/api/conversations?company=${company}&conversation=${original}&intent=read`)).json() as {state?:string,messages?:{id?:number}[]};
  const drawn=(read.messages??[]).some(message=>message.id===reply);
  firstWhy=`; row=${JSON.stringify(kept)}; held=${!!stored}; assistants=[${assistants}] read=${read.state} drawn=${drawn} polled=${parentSession} reply=${reply}`;
 }
 expect(first.ok(),`${first.status()} ${firstBody}${firstWhy}`).toBe(true);
 expect(JSON.parse(firstBody).conversation).toBe(branch);
 // The row is lost, as when the server stopped between the Engine's branch and the row's write; the worker adopts the
 // branch's Engine session under another id (#1694). The original row still holds the parent's session.
 const [branchRow]=await list(`select hermes_session_id from public.conversations where id='${branch}'`);
 const branchSession=String(branchRow.hermes_session_id);
 expect(branchSession).not.toBe(parentSession);
 query(`delete from public.conversations where id='${branch}'`);
 const adopted=randomUUID();
 query(`select public.adopt_branch_conversation('${company}','${parentSession}','${branchSession}','${adopted}')`);
 // The same press with the original branch id answers the adopted Conversation, not a refusal; the Engine answers the
 // same session, and the database answers the one row.
 const retried=await page.request.post('/api/conversations',{data:{company,intent:'branch',conversation:original,reply,branch}});
 const retriedBody=await retried.text();
 expect(retried.ok(),`${retried.status()} ${retriedBody}`).toBe(true);
 expect(JSON.parse(retriedBody).conversation).toBe(adopted);
 const [kept]=await list(`select person_id,agent_id,hermes_session_id from public.conversations where id='${adopted}'`);
 expect(kept).toMatchObject({person_id:omar,agent_id:designer,hermes_session_id:branchSession});
 expect((await list(`select count(*)::int as n from public.conversations where hermes_session_id='${branchSession}'`))[0].n).toBe(1);
 // The adopted Conversation is in the person's list, by the Engine's title for the branch.
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator(`a[href="/c/rs-learning/conversations/${adopted}"]`).first()).toBeVisible({timeout:20000});
});

test('a reply branches into a new Conversation of the person\'s own that ends at it, and the original stays as it was',async({page,browser})=>{
 test.setTimeout(150000);
 const original=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${original}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await send(page,'REPLY Second answer.');
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await send(page,'REPLY Third answer.');
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 const stored=String((await list(`select hermes_session_id from public.conversations where id='${original}'`))[0].hermes_session_id);

 // On a phone ⋯ opens a sheet from the bottom, whole above the composer; Escape closes it.
 await page.setViewportSize({width:390,height:844});
 const latest=replies(page).nth(2).getByRole('button',{name:/^More for Ads’s .+ reply$/});
 await latest.click();
 const sheet=page.getByRole('dialog',{name:/^More for Ads’s .+ reply$/});
 await expect(sheet.getByRole('menuitem',{name:/Branch into a new Conversation/})).toBeInViewport({ratio:1});
 await page.keyboard.press('Escape');
 await expect(sheet).toBeHidden();
 await expect(latest).toBeFocused();
 await page.setViewportSize({width:1280,height:720});
 // ⋯ under the second reply holds the one choice, with its line.
 const second=replies(page).nth(1);
 const more=second.getByRole('button',{name:/^More for Ads’s .+ reply$/});
 await expect(more).toBeVisible({timeout:20000});
 await more.click();
 const choice=page.getByRole('menuitem',{name:/Branch into a new Conversation/});
 await expect(choice).toContainText('Goes on from this reply, in a new Conversation');
 await choice.click();
 // The confirm says what the new Conversation starts with; Branch has the keyboard first, and Escape makes nothing.
 const ask=page.getByRole('dialog',{name:'Branch into a new Conversation?'});
 await expect(ask).toContainText('A new Conversation with Ads goes on from this reply. It starts with:');
 await expect(ask).toContainText(/The 4 messages up to Ads’s .+ reply/);
 await expect(ask).toContainText('This Conversation stays as it is.');
 await expect(ask.getByRole('button',{name:'Branch',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(ask).toBeHidden();
 expect((await list(`select count(*)::int as n from public.conversations where person_id='${omar}' and agent_id='${agent}'`))[0].n).toBe(1);
 await more.click();
 await page.getByRole('menuitem',{name:/Branch into a new Conversation/}).click();
 await page.getByRole('dialog',{name:'Branch into a new Conversation?'}).getByRole('button',{name:'Branch',exact:true}).click();

 // The new Conversation opens at once, with the note at the top, its messages up to the reply and the line after it.
 await expect(page).not.toHaveURL(new RegExp(original),{timeout:20000});
 const branch=new URL(page.url()).pathname.split('/').at(-1)!;
 await expect(page.locator('.toast')).toContainText('Branched. This is the new Conversation');
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await expect(replies(page).nth(1)).toContainText('Second answer.');
 await expect(page.getByText('Third answer.')).toHaveCount(0);
 const note=page.locator('li[data-kind=branched]');
 await expect(note).toContainText(/Branched from .+ · at Ads’s .+ reply/,{timeout:20000});
 // It is the person's own, with the same Agent, on a session of its own, and it shows in their list.
 const [row]=await list(`select person_id,agent_id,agent_name,hermes_session_id from public.conversations where id='${branch}'`);
 expect(row).toMatchObject({person_id:omar,agent_id:agent,agent_name:'Ads'});
 expect(row.hermes_session_id).not.toBe(stored);
 await expect(page.locator(`a[href="/c/rs-learning/conversations/${branch}"]`).first()).toBeVisible({timeout:20000});
 // A message sent there is the branch's alone.
 await send(page,'REPLY In the branch.');
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(replies(page).nth(2)).toContainText('In the branch.');

 // Another Member cannot branch the person's Conversation.
 const other=await browser.newPage();
 await signIn(other,'reviewer@example.com','/c/rs-learning');
 const refused=await other.request.post('/api/conversations',{data:{company,intent:'branch',conversation:original,reply:0,branch:randomUUID()}});
 expect(refused.status()).toBe(404);
 await other.close();

 // Back in the original: all three replies, nothing from the branch, and the quiet line under the reply it came from.
 await note.getByRole('link',{name:'Open the original'}).click();
 await expect(page).toHaveURL(new RegExp(original),{timeout:20000});
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(page.getByText('In the branch.')).toHaveCount(0);
 const made=replies(page).nth(1).locator('.bnote');
 await expect(made).toContainText('A branch was made from this reply',{timeout:20000});
 await expect(replies(page).nth(0).locator('.bnote')).toHaveCount(0);
 await expect(replies(page).nth(2).locator('.bnote')).toHaveCount(0);
 await made.getByRole('link',{name:'Open the branch'}).click();
 await expect(page).toHaveURL(new RegExp(branch),{timeout:20000});
});
