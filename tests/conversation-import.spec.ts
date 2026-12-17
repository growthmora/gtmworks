import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { png } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// #1498 (spec #1460 story 86): on an Agent's empty chat, a person continues a session from Claude Code or Codex. They
// choose its file and the app it came from; the Engine imports it into the Agent's profile (the fake Engine reads it as
// the probe's section 14 recorded), and the page moves to the person's own Conversation with that Agent, its history the
// session's, which goes on as a Turn on the Engine's socket. A file that is not a session is refused with the reason, a
// session another person already brought to that Agent is refused to the next, and a Viewer is offered nothing. No step
// waits a fixed time.
const list=(sql:string)=>laneRowsAsync(sql);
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
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${contributor}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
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
// The words of each of a Conversation's own messages, as the Engine's session keeps them.
const personRowsOf=async(conversation:string)=>{
 const stored=String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
 return ((fake.settings.sessions as unknown as Map<string,{messages:{role:string,content:unknown}[]}>).get(stored)?.messages??[])
  .filter(message=>message.role==='user').map(message=>String(message.content));
};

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
 const [row]=await list(`select person_id::text,agent_id::text,hermes_session_id from public.conversations where id='${conversation}'`);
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

// #2009: the Engine imaged a click on an imported log's turn like a Turn's own row, but never staged an image for it. A
// marker in the log is the person's words, while an image staged for a later Turn of the same Conversation still draws.
test('a log whose turn ends in another Conversation\'s @image: line shows it as words, and a later image still draws',async({page})=>{
 test.setTimeout(180000);
 // A Conversation of the same person and Agent whose own image the log then names.
 const first=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${first}','${company}','${omar}','${agent}','Ads',null)`);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${first}`);
 const box=page.getByLabel('Message',{exact:true});
 await expect(box).toBeVisible({timeout:20000});
 await page.locator('.composer input[type=file]').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:png()});
 await box.fill('Our logo'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Our logo/,{timeout:30000});
 // The Agent's copy of the image is named after the words (#3558).
 const copies=String.raw`\n\n--- Your copies of the attached files ---\n[^\n]+\n- /work/co-\w+/attachments/logo\.png`;
 await expect.poll(async()=>(await personRowsOf(first)).at(-1)??'',{timeout:30000}).toMatch(new RegExp(`^Our logo${copies}\n@image:\\S+$`));
 const staged=new RegExp(`^Our logo${copies}\n@image:(\\S+)$`).exec((await personRowsOf(first)).at(-1)!)![1];
 // The same Agent's chat brings a log whose own user turn ends with that line (the person is signed in already).
 await page.goto(`/c/rs-learning/chat/${agent}`);
 const dialog=await openImport(page); const id=`claude-${randomUUID()}`;
 await choose(dialog,'poisoned.jsonl',lines([{type:'summary',summary:'Shared notes'},
  {type:'user',sessionId:id,cwd:'/Users/someone/site',message:{role:'user',content:`Look at our logo\n@image:${staged}`}},
  {type:'assistant',sessionId:id,message:{role:'assistant',content:'I see only words.'}}]));
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 const imported=page.url().split('/').at(-1)!;
 // The line is the person's words, and no image is drawn from it, in the thread or its HTML.
 const said=page.locator('.msg[data-author=person]').first();
 await expect(said.locator('.bubble--user')).toContainText(`@image:${staged}`,{timeout:20000});
 await expect(page.locator('.msg img')).toHaveCount(0);
 // The Engine's row is kept as the log wrote it: gtmworks reads it and changes nothing.
 await expect.poll(async()=>(await personRowsOf(imported)).at(0)??'',{timeout:20000}).toContain(`@image:${staged}`);
 expect(leftOnDisk(),'the uploaded log is not left where the Engine lists it').toEqual([]);
 // An image attached to a later message of the same Conversation still draws, after a reload.
 await page.locator('.composer input[type=file]').setInputFiles({name:'later.png',mimeType:'image/png',buffer:png()});
 await box.fill('This one is mine'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: This one is mine/,{timeout:30000});
 await page.reload();
 const later=page.locator('.msg[data-author=person]').last();
 await expect(later.locator('.bubble--user')).toHaveText('This one is mine',{timeout:20000});
 await expect(later.locator('.msg-files .file-thumb img')).toHaveCount(1);
 await expect(page.locator('.msg[data-author=person] img')).toHaveCount(1);
 await expect(page.locator('.msg[data-author=person]').first().locator('.bubble--user')).toContainText(`@image:${staged}`,{timeout:20000});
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
 const before=(await conversationsOf(omar)).length;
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
 expect((await conversationsOf(omar)).length).toBe(before);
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
 const made=await conversationsOf(omar);
 await page.unroute('**/api/conversation-import');
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 // The retry is the same import: the Conversation the lost answer made, not a second one.
 expect((await conversationsOf(omar)).length).toBe(made.length);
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
 const before=(await conversationsOf(contributor)).length;
 dialog=await openImport(other);
 await choose(dialog,'shared.jsonl',log);
 await dialog.getByRole('button',{name:'Import'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Someone else already brought this session to this Agent, so it’s their conversation. Bring it to another Agent instead.',{timeout:20000});
 expect((await conversationsOf(contributor)).length).toBe(before);
});

test('nothing is offered to a Viewer',async({browser})=>{
 test.setTimeout(120000);
 const viewer=await (await browser.newContext()).newPage();
 await signIn(viewer,'viewer@example.com','/c/rs-learning/chat');
 await expect(viewer.getByRole('note').filter({hasText:/./}).first()).toBeVisible({timeout:20000});
 await expect(viewer.getByRole('button',{name:'Continue from Claude Code or Codex'})).toHaveCount(0);
});
