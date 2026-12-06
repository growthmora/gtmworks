import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1498 (spec #1460 story 86): on an Agent's empty chat, a person continues a session from Claude Code or Codex. They
// choose its file and the app it came from; the Engine imports it into the Agent's profile (the fake Engine reads it as
// the probe's section 11 recorded), and the page moves to the person's own Conversation with that Agent, its history the
// session's, which goes on as a Turn on the Engine's socket. A file that is not a session is refused with the reason, a
// session another person already brought to that Agent is refused to the next, and where the Company's Conversations do
// not run on the socket, or for a Viewer, nothing is offered. No step waits a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const list=(sql:string)=>{ const read=JSON.parse(query(sql)) as Record<string,unknown>[]|{rows:Record<string,unknown>[]}; return Array.isArray(read)?read:read.rows; };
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
 query(`update public.people set language='en' where id in ('${omar}','${contributor}')`);
 query(`do $$ begin
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}');
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const lines=(rows:object[])=>rows.map(row=>JSON.stringify(row)).join('\n')+'\n';
const claudeLog=(id:string)=>lines([{type:'summary',summary:'Pricing page review'},
 {type:'user',sessionId:id,cwd:'/Users/someone/site',message:{role:'user',content:'Review the pricing page copy'}},
 {type:'assistant',sessionId:id,message:{role:'assistant',content:[{type:'text',text:'Here is my review.'},{type:'tool_use',name:'Read',input:{}}]}},
 {type:'assistant',sessionId:id,message:{role:'assistant',content:'Shorten the headline.'}}]);
const codexLog=lines([{type:'session_meta',payload:{id:`codex-${randomUUID()}`,cwd:'/home/someone/app'}},
 {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Draft a launch email'}]}},
 {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Subject: We are live'}]}}]);
// What the Engine still has of an uploaded log where its importer lists them.
const leftOnDisk=()=>[...(fake.settings.fileBytes as Map<string,unknown>).keys()].filter(path=>/^\/opt\/data\/\.(claude|codex)\//.test(path));
const conversationsOf=(person:string)=>list(`select id::text,agent_id::text,hermes_session_id from public.conversations where person_id='${person}' and agent_id='${agent}' order by created_at`);

const openImport=async(page:Page)=>{
 await page.getByRole('button',{name:'Continue from Claude Code or Codex'}).click();
 const dialog=page.getByRole('dialog',{name:'Continue a session from another app'});
 await expect(dialog).toBeVisible();
 return dialog;
};
const choose=async(dialog:ReturnType<Page['getByRole']>,name:string,text:string)=>
 dialog.getByLabel('Session file').setInputFiles({name,mimeType:'application/x-ndjson',buffer:Buffer.from(text)});

test('a Claude Code session becomes the person\'s own Conversation with the Agent they chose, its history readable, and it goes on',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 const dialog=await openImport(page);
 await expect(dialog.getByText('Bring a Claude Code or Codex session into a new conversation with Ads.',{exact:false})).toBeVisible();
 await expect(dialog.getByRole('radio',{name:'Claude Code'})).toHaveAttribute('aria-checked','true');
 await choose(dialog,'4f1c.jsonl',claudeLog(`claude-${randomUUID()}`));
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 const conversation=page.url().split('/').at(-1)!;
 // The session's own messages, read from the Engine as any Conversation's are.
 await expect(page.locator('.msg').filter({hasText:'Review the pricing page copy'})).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Shorten the headline.'})).toBeVisible();
 const [row]=list(`select person_id::text,agent_id::text,hermes_session_id from public.conversations where id='${conversation}'`);
 expect(row).toMatchObject({person_id:omar,agent_id:agent});
 const stored=String(row.hermes_session_id);
 expect((fake.settings.sessions as unknown as Map<string,{profile:string,source:string}>).get(stored)).toMatchObject({profile,source:'claude-code'});
 expect(leftOnDisk(),'the uploaded log is not left where the Engine lists it').toEqual([]);
 // It goes on as a Turn on the Engine's socket, with no Run.
 const runs=fake.settings.runs.length;
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('REPLY Carried on from the session.'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Carried on from the session.'})).toBeVisible({timeout:20000});
 expect(fake.settings.runs.length,'no Run was started').toBe(runs);
 await page.reload();
 await expect(page.locator('.msg').filter({hasText:'Review the pricing page copy'})).toBeVisible({timeout:20000});
});

test('a Codex log is taken as Codex\'s by its name, and imported',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 const dialog=await openImport(page);
 await choose(dialog,'rollout-2026-12-05T10-00-00-abc.jsonl',codexLog);
 await expect(dialog.getByRole('radio',{name:'Codex'})).toHaveAttribute('aria-checked','true');
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Subject: We are live'})).toBeVisible({timeout:20000});
});

test('a file that is not a session is refused with the reason, and nothing is made',async({page})=>{
 test.setTimeout(120000);
 const before=conversationsOf(omar).length;
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 const dialog=await openImport(page);
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Choose the session file.');
 await choose(dialog,'notes.jsonl','Some notes, not a session.\n');
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('This file isn’t a Claude Code or Codex session: the agent engine found no conversation in it. Check the file, and that you chose the app it came from.',{timeout:20000});
 // A Codex log said to be Claude Code's is no session the Engine can read either.
 await choose(dialog,'codex.jsonl',codexLog);
 await dialog.getByRole('radio',{name:'Claude Code'}).click();
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(dialog.getByRole('alert')).toContainText('isn’t a Claude Code or Codex session',{timeout:20000});
 await expect(dialog).toBeVisible();
 expect(conversationsOf(omar).length).toBe(before);
 expect(leftOnDisk()).toEqual([]);
 await dialog.getByRole('button',{name:'Cancel'}).click();
 await expect(dialog).toBeHidden();
});

test('an answer lost on its way back says the outcome is unknown, and the same file again imports it once',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 const dialog=await openImport(page);
 await choose(dialog,'lost.jsonl',claudeLog(`claude-${randomUUID()}`));
 // The server imports it, and its answer never reaches the page.
 await page.route('**/api/conversation-import',async route=>{ await route.fetch(); await route.abort(); });
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('The agent engine didn’t answer in time, so it isn’t clear whether the session was imported. Try again: bringing the same file again is safe.',{timeout:20000});
 const made=conversationsOf(omar);
 await page.unroute('**/api/conversation-import');
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 // The retry is the same import: the Conversation the lost answer made, not a second one.
 expect(conversationsOf(omar).length).toBe(made.length);
 expect(made.map(row=>row.id)).toContain(page.url().split('/').at(-1));
});

test('a session another person already brought to the Agent is refused to the next, and stays the first person\'s',async({page,browser})=>{
 test.setTimeout(120000);
 const log=claudeLog(`claude-${randomUUID()}`);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 let dialog=await openImport(page);
 await choose(dialog,'shared.jsonl',log);
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 const first=page.url().split('/').at(-1)!;
 // Brought again by its own person, it is their Conversation again, not a second one.
 await page.goto(`/c/rs-learning/chat/${agent}`);
 dialog=await openImport(page);
 await choose(dialog,'shared-again.jsonl',log);
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(page).toHaveURL(new RegExp(`/conversations/${first}$`),{timeout:20000});
 const other=await (await browser.newContext()).newPage();
 await signIn(other,'reviewer@example.com',`/c/rs-learning/chat/${agent}`);
 const before=conversationsOf(contributor).length;
 dialog=await openImport(other);
 await choose(dialog,'shared.jsonl',log);
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Someone else already brought this session to this Agent, so it’s their conversation. Bring it to another Agent instead.',{timeout:20000});
 expect(conversationsOf(contributor).length).toBe(before);
});

test('nothing is offered where the Company\'s Conversations do not run on the socket, nor to a Viewer',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.getByRole('button',{name:'Continue from Claude Code or Codex'})).toBeVisible();
 query(`update public.companies set conversation_socket=false where id='${company}'`);
 try {
  await page.reload();
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await expect(page.getByRole('button',{name:'Continue from Claude Code or Codex'})).toHaveCount(0);
  // Asked for all the same, the import is refused before the Engine is asked.
  const refused=await page.request.post('/api/conversation-import',{multipart:{company,conversation:randomUUID(),agent,source:'claude',
   file:{name:'one.jsonl',mimeType:'application/x-ndjson',buffer:Buffer.from(claudeLog(`claude-${randomUUID()}`))}}});
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({error:'conversationImportOff'});
 } finally { query(`update public.companies set conversation_socket=true where id='${company}'`); }
 const viewer=await (await browser.newContext()).newPage();
 await signIn(viewer,'viewer@example.com','/c/rs-learning/chat');
 await expect(viewer.getByRole('note').filter({hasText:/./}).first()).toBeVisible({timeout:20000});
 await expect(viewer.getByRole('button',{name:'Continue from Claude Code or Codex'})).toHaveCount(0);
});
