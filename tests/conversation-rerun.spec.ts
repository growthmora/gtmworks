import { test, expect, freshSeed, laneRowsAsync, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { png } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// #1504: in their own private Conversation on the Engine's socket, the person regenerates the latest reply and edits a
// message they sent to run the Conversation again from it (the Engine's prompt.submit with truncate_before_row_id, faked
// in tests/fake-hermes-socket/turns.mjs as the probe's part 11 read it; design-reference-conversation/
// 6-acting-on-a-message.html). Every step waits on what the page shows, never a time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const list=laneRowsAsync;
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id in ('${omar}','${viewer}')`);
 query(`do $$ begin
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const fresh=()=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 return conversation;
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const replies=(page:Page)=>page.locator('.msg[data-author=agent]');
const said=(page:Page)=>page.locator('.msg[data-author=person]');
// The person's messages the Engine's session holds now: their words, and their rows.
const sessionUser=async(conversation:string)=>{
 const stored=String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
 return (fake.settings.sessions.get(stored)?.messages??[]).filter((row:{role:string})=>row.role==='user') as {content:string,row_id:number}[];
};
const sessionSaid=async(conversation:string)=>(await sessionUser(conversation)).map(row=>row.content);
// TEMPORARY diagnostics (#1943): what the Engine, the row and the page held when the first read came back empty.
const diagnose=async(page:Page,conversation:string,where:string)=>{
 if((await sessionUser(conversation)).length) return;
 const at=Date.now();
 const row=(await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0];
 const chat=fake.settings.chat as any;
 const sessions=[...fake.settings.sessions.entries()].slice(-4).map(([id,s]:[string,any])=>({id,roles:s.messages.map((m:any)=>`${m.role}:${String(m.content).slice(0,40)}`)}));
 const live=[...chat.live.values()].slice(-3).map((c:any)=>({live:c.live,stored:c.stored,running:c.running,gone:c.gone,queue:c.queue.length,images:c.images}));
 const rows=await page.locator('.msg').evaluateAll(els=>els.map(el=>`${el.getAttribute('data-author')}/${el.getAttribute('data-kind')}/${el.className}: ${(el.textContent||'').slice(0,80)}`));
 console.log(`DIAG1943 ${where} row=${JSON.stringify(row)} submitted=${JSON.stringify(chat.submitted.slice(-3))} live=${JSON.stringify(live)} sessions=${JSON.stringify(sessions)} page=${JSON.stringify(rows)}`);
 for(let i=0;i<100&&!(await sessionUser(conversation)).length;i++) await new Promise(r=>setTimeout(r,100));
 const row2=(await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0];
 console.log(`DIAG1943 ${where} after ${Date.now()-at}ms user rows=${(await sessionUser(conversation)).length} row=${JSON.stringify(row2)}`);
};
async function threeTurns(page:Page,conversation:string) {
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 for(const [at,words] of ['First answer.','Second answer.','Third answer.'].entries()) {
  await send(page,`REPLY ${words}`);
  await expect(replies(page)).toHaveCount(at+1,{timeout:20000});
  await expect(replies(page).nth(at)).toContainText(words);
 }
}

test('Regenerate under the latest reply asks again: one reply to the message, after a reload as before it',async({page})=>{
 test.setTimeout(150000);
 const conversation=fresh();
 await threeTurns(page,conversation);
 // Only the latest reply offers it.
 await expect(replies(page).nth(1).getByRole('button',{name:'Regenerate'})).toHaveCount(0);
 const regenerate=replies(page).nth(2).getByRole('button',{name:'Regenerate'});
 const before=(await sessionUser(conversation)).at(-1)!.row_id;
 await replies(page).nth(2).hover();
 await regenerate.click();
 // The Engine wrote the message again on a row of its own, and the session holds it once.
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(before);
 expect(await sessionSaid(conversation)).toEqual(['REPLY First answer.','REPLY Second answer.','REPLY Third answer.']);
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(replies(page).nth(2)).toContainText('Third answer.');
 await expect(replies(page).nth(2).getByRole('button',{name:'Regenerate'})).toBeVisible({timeout:20000});
 await page.reload();
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(said(page)).toHaveCount(3);
});

test('an earlier message edited runs the Conversation again from its new words: what came after leaves it',async({page})=>{
 test.setTimeout(150000);
 const conversation=fresh();
 await threeTurns(page,conversation);
 const second=said(page).nth(1);
 await second.hover();
 await second.getByRole('button',{name:'Edit',exact:true}).click();
 const editor=page.getByRole('textbox',{name:/^Edit your .+ message$/});
 await expect(editor).toBeFocused();
 await expect(page.getByText('Ads answers again from here. What came after it leaves the Conversation.')).toBeVisible();
 const rerun=page.getByRole('button',{name:'Rerun from this prompt'});
 await expect(rerun).toBeDisabled();
 // Esc gives the message back as it was, and the focus to its Edit.
 await editor.press('Escape');
 await expect(editor).toHaveCount(0);
 await expect(second.getByRole('button',{name:'Edit',exact:true})).toBeFocused();
 await second.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('REPLY Edited answer.');
 await page.getByRole('button',{name:'Rerun from this prompt'}).click();
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await expect(replies(page).nth(1)).toContainText('Edited answer.',{timeout:20000});
 await expect(page.getByText('Third answer.')).toHaveCount(0);
 // The Agent's view holds the new words and nothing that came after them.
 expect(await sessionSaid(conversation)).toEqual(['REPLY First answer.','REPLY Edited answer.']);
 // Pressed right after the last reply came: the page's own copy of the message it sent last is cut with it.
 await page.reload();
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await expect(said(page)).toHaveCount(2);
 await expect(said(page).nth(1)).toContainText('Edited answer.');
});

test('an edit while a Turn runs stops it first and keeps the person\'s change',async({page})=>{
 test.setTimeout(150000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 // A Turn the fake holds until it is stopped.
 await send(page,'DELAY 1\nREPLY Never seen.');
 await expect.poll(()=>sessionSaid(conversation),{timeout:20000}).toHaveLength(2);
 const first=said(page).nth(0);
 await first.hover();
 await first.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('REPLY After the stop.');
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).press('Control+Enter');
 await expect(replies(page).last()).toContainText('After the stop.',{timeout:30000});
 await expect(page.getByText('Never seen.')).toHaveCount(0);
 await expect.poll(()=>sessionSaid(conversation),{timeout:20000}).toEqual(['REPLY After the stop.']);
 await page.reload();
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await expect(replies(page).first()).toContainText('After the stop.');
});

test('someone who may not write is offered neither, and is refused',async({page,browser})=>{
 test.setTimeout(150000);
 const conversation=fresh();
 await threeTurns(page,conversation);
 const row=(await sessionUser(conversation)).at(-1)!.row_id;
 // The same Conversation as a Viewer's own: its messages drawn, neither Regenerate nor Edit.
 query(`update public.conversations set person_id='${viewer}' where id='${conversation}'`);
 query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${agent}') on conflict do nothing`);
 const other=await browser.newPage();
 await signIn(other,'viewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(replies(other)).toHaveCount(3,{timeout:20000});
 await replies(other).nth(2).hover();
 await expect(other.getByRole('button',{name:'Regenerate'})).toHaveCount(0);
 await said(other).nth(0).hover();
 await expect(other.getByRole('button',{name:'Edit',exact:true})).toHaveCount(0);
 const refused=await other.request.post('/api/conversations',{data:{company,intent:'regenerate',conversation,row,sendKey:randomUUID()}});
 expect(refused.ok()).toBe(false);
 await other.close();
 expect(await sessionSaid(conversation)).toHaveLength(3);
});

test('a message with an image runs again with its image',async({page})=>{
 test.setTimeout(150000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await page.locator('.composer input[type=file]').setInputFiles({name:'shot.png',mimeType:'image/png',buffer:png()});
 await send(page,'REPLY Seen the image.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await diagnose(page,conversation,'157');
 const image=/\n@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/;
 const [first]=await sessionUser(conversation);
 expect(first.content).toMatch(image);
 await replies(page).nth(0).hover();
 await replies(page).nth(0).getByRole('button',{name:'Regenerate'}).click();
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(first.row_id);
 const [again]=await sessionUser(conversation);
 expect(again.content).toMatch(image);
 expect(again.content.startsWith('REPLY Seen the image.')).toBe(true);
 // An edit changes the words only: the image goes on with the new ones.
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await said(page).nth(0).hover();
 await said(page).nth(0).getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('REPLY Seen it again.');
 await page.getByRole('button',{name:'Rerun from this prompt'}).click();
 await expect(replies(page).last()).toContainText('Seen it again.',{timeout:20000});
 await expect.poll(async()=>(await sessionUser(conversation)).map(row=>row.content.split('\n')[0]),{timeout:20000}).toEqual(['REPLY Seen it again.']);
 expect((await sessionUser(conversation))[0].content).toMatch(image);
});

test('a message of only an image is run again, not refused as empty',async({page})=>{
 test.setTimeout(150000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await page.locator('.composer input[type=file]').setInputFiles({name:'shot.png',mimeType:'image/png',buffer:png()});
 await page.getByLabel('Message',{exact:true}).press('Enter');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await diagnose(page,conversation,'185');
 const [first]=await sessionUser(conversation);
 expect(first.content).toMatch(/@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/);
 await replies(page).nth(0).hover();
 await replies(page).nth(0).getByRole('button',{name:'Regenerate'}).click();
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(first.row_id);
 const again=await sessionUser(conversation);
 expect(again).toHaveLength(1);
 expect(again[0].content).toMatch(/@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/);
});
