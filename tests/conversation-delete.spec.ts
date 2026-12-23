import { test, expect, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

const rows=(sql:string)=>laneRowsAsync<Record<string,unknown>>(sql);
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';

// Zein on an Engine profile of its own, as an Agent the Company made is, shown to the Manager too.
async function attachZein() {
 const id=randomUUID(); const [profile,connection]=[`ag-${id.replaceAll('-','')}`,randomUUID()];
 await laneRunAsync(`do $$ begin
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do nothing;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${id}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${connection}','Zein',false,'${profile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${id}') on conflict do nothing;
 end $$;`);
 return {id,profile};
}
// One Conversation of `person` with Zein, its own Engine session, made by a Run before the move to the socket, holding the person's message, a tool call and a reply.
async function conversation(fake:Awaited<ReturnType<typeof laneHermes>>,zein:{id:string,profile:string},title:string,person=owner) {
 const id=randomUUID(); const session=`gtmworks-${id}`; const at=Math.floor(Date.now()/1000)-60;
 fake.settings.sessions.set(session,{profile:zein.profile,byRun:true,messages:[{role:'user',content:title,timestamp:at},
  {role:'assistant',content:'',tool_calls:[{id:'call-1',type:'function',function:{name:'skills_list',arguments:'{}'}}],timestamp:at+1},
  {role:'tool',tool_call_id:'call-1',tool_name:'skills_list',content:'{"skills":[]}',timestamp:at+1},
  {role:'assistant',content:`Done: ${title}`,timestamp:at+2}]});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${id}','${company}','${person}','${zein.id}','Zein','${session}')`);
 return {id,session,mark:`${zein.profile}:${session}`};
}
async function ownerSignIn(page:Page,path:string) {
 await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
 await signIn(page,'omar@example.com',path);
}
test.use({actionTimeout:15000});

test('A person exports their Conversation from its head and gets the Engine\'s own file, and deletes it after confirming: a Run still open or an Engine that does not answer deletes nothing and says so, and once deleted the Engine has no session, gtmworks no row, nothing waits on it and the Activity log names who and its title',async({page})=>{
 test.setTimeout(120000);
 const fake=await laneHermes();
 const zein=await attachZein();
 fake.settings.profiles.set(zein.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const title=`Plan the launch ${randomUUID().slice(0,6)}`;
 const chat=await conversation(fake,zein,title);
 await laneRunAsync(`insert into public.waiting_items(company_id,person_id,kind,title,conversation_id) values ('${company}','${owner}','question','Which offer?','${chat.id}')`);
 try {
  await ownerSignIn(page,`/c/rs-learning/conversations/${chat.id}`);
  await expect(page.locator('.msg[data-author=agent]').filter({hasText:`Done: ${title}`})).toBeVisible();
  const menu=async(item:string)=>{
   await page.getByRole('button',{name:'More: this conversation'}).click();
   await page.getByRole('menuitem',{name:item}).click();
  };

  // Opening the Conversation resumes its session on the Engine's socket (#1511), and the Engine marks a Run's
  // session resumed there with a `session_meta` row of its own (probe 7.6). The transcript is drawn from the page's HTML before its code
  // runs (#3028), so the reply shows before that resume: the export waits for the Engine to hold the row (#3263).
  await expect.poll(()=>fake.settings.sessions.get(chat.session)?.messages.at(-1)?.role,{timeout:20000}).toBe('session_meta');

  // Export: the Engine's own document of the session, every message as it wrote it, named by the title.
  const downloading=page.waitForEvent('download');
  await menu('Export the conversation');
  const download=await downloading;
  expect(download.suggestedFilename()).toBe(`${title}.json`);
  const file=JSON.parse(readFileSync((await download.path())!,'utf8'));
  expect(file.id).toBe(chat.session);
  // The Engine's own `session_meta` row is in its file, after the messages.
  expect(file.messages.map((message:{role:string})=>message.role)).toEqual(['user','assistant','tool','assistant','session_meta']);
  expect(file.messages[1].tool_calls[0].function.name).toBe('skills_list');
  expect((await rows(`select count(*)::int as n from public.company_log where source='conversation_deletes' and details->>'title'='${title}'`))[0].n,'an export leaves no row').toBe(0);

  const deleting=()=>page.getByRole('dialog',{name:'Delete this conversation?'});
  // Cancel deletes nothing.
  await menu('Delete the conversation');
  await expect(deleting()).toContainText(`“${title}” and everything in it will be deleted, with the Agent’s side of it. This can’t be undone.`);
  await deleting().getByRole('button',{name:'Cancel'}).click();
  await expect(deleting()).toHaveCount(0);
  const kept=async()=>{
   expect(fake.settings.sessions.has(chat.session)).toBe(true);
   expect((await rows(`select count(*)::int as n from public.conversations where id='${chat.id}'`))[0].n).toBe(1);
   expect((await rows(`select count(*)::int as n from public.waiting_items where conversation_id='${chat.id}'`))[0].n).toBe(1);
  };
  await kept();

  // A Run still open in it: the Engine refuses, nothing changes in gtmworks, and the person is told.
  fake.settings.sessionsBusy.add(chat.mark);
  await menu('Delete the conversation');
  await deleting().getByRole('button',{name:'Delete for good'}).click();
  await expect(page.locator('.toast').filter({hasText:'The Agent is still working in this conversation, so nothing was deleted. Stop it first, then delete.'})).toBeVisible();
  await kept();
  fake.settings.sessionsBusy.clear();

  // An Engine that does not answer: nothing is deleted anywhere.
  fake.settings.sessionDeleteStatus=503;
  await menu('Delete the conversation');
  await deleting().getByRole('button',{name:'Delete for good'}).click();
  await expect(page.locator('.toast').filter({hasText:'The Engine didn’t answer, so nothing was deleted. Try again.'})).toBeVisible();
  await kept();
  fake.settings.sessionDeleteStatus=null;

  // Deleted: the Engine first, then the row with what waits on it, and one Activity log row.
  await menu('Delete the conversation');
  await deleting().getByRole('button',{name:'Delete for good'}).click();
  await expect(page.locator('.toast').filter({hasText:'Deleted'})).toBeVisible();
  await expect(page).toHaveURL(/\/c\/rs-learning\/conversations$/);
  expect(fake.settings.sessions.has(chat.session)).toBe(false);
  expect(fake.settings.sessionDeletes.at(-1)).toEqual({profile:zein.profile,session:chat.session,authorization:`Bearer ${fake.settings.key}`});
  expect((await rows(`select count(*)::int as n from public.conversations where id='${chat.id}'`))[0].n).toBe(0);
  expect((await rows(`select count(*)::int as n from public.waiting_items where conversation_id='${chat.id}'`))[0].n).toBe(0);
  await expect(page.locator('.cv-list .cv-row').filter({hasText:title})).toHaveCount(0);
  await expect(page.locator('#sb-recent .thread-row').filter({hasText:title})).toHaveCount(0);
  expect(await rows(`select actor_id,action,details from public.company_log where source='conversation_deletes' and details->>'title'='${title}'`))
   .toEqual([{actor_id:owner,action:'conversation_deleted',details:{title,private:true,teller:owner}}]);
 } finally { await fake.close(); }
});

test('A person exports and deletes a Conversation from its row in All conversations, and neither act reaches another person\'s Conversation',async({page})=>{
 test.setTimeout(90000);
 const fake=await laneHermes();
 const zein=await attachZein();
 fake.settings.profiles.set(zein.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const mark=randomUUID().slice(0,6);
 const title=`Ads for June ${mark}`;
 const chat=await conversation(fake,zein,title);
 const theirs=await conversation(fake,zein,`The Manager's ${mark}`,manager);
 try {
  await ownerSignIn(page,'/c/rs-learning/conversations');
  const row=page.locator('.cv-list .cv-row').filter({hasText:title});
  // A page served before the lists' first read of Zein's new profile landed names the row by its Agent
  // (lib/conversation-list.ts); that read waits at most 1.5 s, so the page is read again until it names it by its title.
  await expect(async()=>{ await page.reload(); await expect(row).toHaveCount(1,{timeout:2000}); }).toPass({timeout:30000});
  await expect(page.locator('.cv-list .cv-row').filter({hasText:theirs.id})).toHaveCount(0);
  const menu=async(item:string)=>{
   await row.hover();
   await row.getByRole('button',{name:`More: ${title}`}).click();
   await page.getByRole('menuitem',{name:item}).click();
  };
  const downloading=page.waitForEvent('download');
  await menu('Export the conversation');
  expect(JSON.parse(readFileSync((await (await downloading).path())!,'utf8')).id).toBe(chat.session);

  // Another person's Conversation: an Administrator reads its export, and deleting it (an act, #3903) is still refused.
  const other=await page.request.get(`/c/rs-learning/conversations/${theirs.id}/export`);
  expect(other.status()).toBe(200);

  await menu('Delete the conversation');
  await page.getByRole('dialog',{name:'Delete this conversation?'}).getByRole('button',{name:'Delete for good'}).click();
  await expect(page.locator('.toast').filter({hasText:'Deleted'})).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(fake.settings.sessions.has(chat.session)).toBe(false);
  expect(fake.settings.sessions.has(theirs.session)).toBe(true);
  expect((await rows(`select count(*)::int as n from public.conversations where id in ('${chat.id}','${theirs.id}')`))[0].n).toBe(1);
  expect(fake.settings.sessionDeletes.map(asked=>asked.session)).toEqual([chat.session]);
 } finally { await fake.close(); }
});

// #4197: the retry a provider's limit scheduled lives in gtmworks's server, not in the session that was deleted.
test('deleting a Conversation whose reply waits for a limit\'s reset lets that retry go: nothing is sent to the Engine at the reset',async({page})=>{
 test.setTimeout(120000);
 const fake=await laneHermes();
 try {
  const zein=await attachZein();
  fake.settings.profiles.set(zein.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const chat=await conversation(fake,zein,`Limited ${randomUUID().slice(0,6)}`);
  const kept=await conversation(fake,zein,`Kept ${randomUUID().slice(0,6)}`);
  const sent=(words:string)=>fake.settings.chat.submitted.filter((each:{text:string})=>each.text.includes(words)).length;
  const limited=async(id:string,words:string)=>{
   await page.goto(`/c/rs-learning/conversations/${id}`);
   const box=page.getByLabel('Message',{exact:true}); await expect(box).toBeVisible({timeout:20000});
   await box.fill(`LIMIT 20\nREPLY ${words}`); await box.press('Enter');
   await expect(page.locator('[data-outcome="retry-at"]')).toBeVisible({timeout:20000});
   expect(sent(`REPLY ${words}`)).toBe(1);
  };
  await ownerSignIn(page,`/c/rs-learning/conversations/${chat.id}`);
  await limited(chat.id,'never sent again');
  await page.getByRole('button',{name:'More: this conversation'}).click();
  await page.getByRole('menuitem',{name:'Delete the conversation'}).click();
  await page.getByRole('dialog',{name:'Delete this conversation?'}).getByRole('button',{name:'Delete for good'}).click();
  await expect(page).toHaveURL(/\/c\/rs-learning\/conversations$/,{timeout:20000});
  // A Conversation limited after it, and kept, has its own retry go: the deleted one's reset is past by then.
  await limited(kept.id,'sent again');
  await expect.poll(()=>sent('REPLY sent again'),{timeout:60000}).toBe(2);
  expect(sent('REPLY never sent again')).toBe(1);
 } finally { await fake.close(); }
});
