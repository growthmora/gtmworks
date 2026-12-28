import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const lead='a1476000-0000-0000-0000-000000000001';
const conversation='c1476000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
// The Conversation's session in the Engine, a new one each time the file starts: the lane's server keeps for 15 s that an
// Engine answered a session missing, as the fake of a file run between two repeats of this one does (#5299).
let session='';
// The Contributor's one Conversation with Lead, an Engine session on Lead's profile whose title is its first message. It
// is made in beforeAll, so a retry in a new worker starts from the seed again rather than inserting the rows twice (#1617).
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 session=`session-${randomUUID()}`;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // Its second message holds words its title does not (#1551), Arabic among them.
 fake.settings.sessions.set(session,{profile,messages:[
  {role:'user',content:'Launch-week report',timestamp:Math.floor(Date.now()/1000)-60},
  {role:'assistant',content:'Make three Reels Ideas for تلات products',timestamp:Math.floor(Date.now()/1000)-30},
  // A tool's output, which the Engine indexes too (#2943): its words are found by no one's search.
  {role:'tool',tool_name:'write_file',content:'{"bytes_written": 539, "dirs_created": true, "path": "/work/briefing.md"}',timestamp:Math.floor(Date.now()/1000)-20},
  // An assistant's tool call, which the Engine indexes too (#3285): its words are found by no one's search either.
  {role:'assistant',content:'',tool_calls:[{id:'call-3285',type:'function',function:{name:'terminal',arguments:JSON.stringify({command:'whoami && pwd && which weasyprint'})}}],timestamp:Math.floor(Date.now()/1000)-10}]});
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','f1476000-0000-0000-0000-000000000001','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${contributor}','${lead}','Lead','${session}')`);
});
test.afterAll(async()=>{ await fake?.close(); });
async function asPerson(page:Page,email:string,id:string) {
 await query(`update public.people set language='en' where id='${id}'`);
 await signIn(page,email,'/c/rs-learning/home');
}
// The key is heard once the page is wired, which a press waits for (tests/wired.ts).
async function pressSearchKey(page:Page,name='Search') {
 await page.keyboard.press('Control+k');
 await expect(page.getByRole('dialog',{name}),'the Search box opens on Ctrl K').toBeVisible();
}

test('Ctrl K finds a Contributor\'s Conversation by its title and opens it, and offers them no Administrator setting',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await expect(field).toBeFocused();
 await field.fill('launch week');
 const found=page.getByRole('option',{name:/Launch-week report/});
 await expect(found).toHaveAttribute('aria-selected','true');
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${conversation}$`));
 await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
 // The Administrator's settings are not offered to a Contributor, by any word of their names.
 await pressSearchKey(page);
 for(const words of ['backup','tool keys']) {
  await field.fill(words);
  await expect(page.getByRole('status').filter({hasText:`Nothing matches “${words}”`})).toBeAttached();
  await expect(page.getByRole('option')).toHaveCount(0);
 }
 await field.fill('account');
 await expect(page.getByRole('option',{name:/Your account/})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
});

// #2063, #4130: an Agent's own page has a Tools tab, and the box finds it by "skill", "skills" and "tools" and opens
// that tab at its Tools part.
test('typing "skills" offers an Agent\'s Tools and skills and opens its Tools tab at that part',async({page})=>{
 await asPerson(page,'omar@example.com','20000000-0000-0000-0000-000000000001');
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 for(const words of ['skill','skills','tools']){
  await field.fill(words);
  await expect(page.getByRole('option',{name:/Tools and skills of Lead/})).toBeVisible();
 }
 const found=page.getByRole('option',{name:/Tools and skills of Lead/});
 await expect(found).toContainText('Agents');
 await found.click();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/agents/${lead}/tools#set-h-tools$`));
 const tools=page.getByRole('main').locator('#set-h-tools');
 await expect(tools).toBeInViewport();
 await expect(tools).toBeFocused();
});

// #1551: words inside a Conversation's message, not its title, are found under "In messages" with the Engine's snippet,
// and the row opens the Conversation. Arabic is found the same way.
test('a word inside a message is found under "In messages" and opens the Conversation',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 for(const [words,snippet] of [['reels','Reels Ideas'],['تلات','تلات']]) {
  await field.fill(words);
  const group=page.getByRole('group',{name:'In messages'});
  await expect(group).toBeVisible();
  const found=group.getByRole('option',{name:/Launch-week report/});
  await expect(found).toContainText(snippet);
  await expect(group.getByRole('option')).toHaveCount(1);
  // The title does not hold the word, so Conversations has nothing for it.
  await expect(page.getByRole('group',{name:'Conversations'})).toHaveCount(0);
  if(words==='تلات') continue;
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${conversation}$`));
  await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
  await pressSearchKey(page);
 }
});

// #5299: the words found are read where they stand, however far back in the chat, and not looked for from its end.
test('a word said long ago in a Conversation opens it at the message, and another result goes to its own',async({page})=>{
 test.setTimeout(90000);
 const long=randomUUID(), started=Math.floor(Date.now()/1000)-300*60;
 fake.settings.sessions.set(`session-${long}`,{profile,messages:Array.from({length:160},(_,at)=>({role:at%2?'assistant':'user',finish_reason:at%2?'stop':undefined,timestamp:started+at*60,message_uid:`long-${at}`,
  content:at===2?'Which pelican suits the poster?':at===3?`${'A long answer first. '.repeat(120)}\n\nThe **heron** suits it better.`:at%2?`Answer ${at}`:`Question ${at}`}))});
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${long}','${company}','${contributor}','${lead}','Lead','session-${long}')`);
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await field.fill('heron');
 await expect(page.getByRole('group',{name:'In messages'}).getByRole('option')).toHaveCount(1);
 await page.keyboard.press('Enter');
 const said=page.locator('li[data-reply]').filter({has:page.locator('.bubble--agent',{hasText:'suits it better'})});
 await expect(said).toHaveAttribute('data-cited','',{timeout:30000});
 await expect(said.locator('strong')).toBeInViewport();
 expect(await page.evaluate(()=>[...(CSS.highlights.get('gw-cited')??[])].map(range=>(range as Range).toString()).join(' '))).toBe('heron');
 // The address is the chat's own again, and what is typed next goes in its message box.
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${long}$`));
 await page.keyboard.type('Use that one');
 await expect(page.getByRole('textbox',{name:'Message',exact:true})).toHaveValue('Use that one');
 await pressSearchKey(page);
 await field.fill('pelican');
 await expect(page.getByRole('group',{name:'In messages'}).getByRole('option')).toHaveCount(1);
 await page.keyboard.press('Enter');
 await expect(page.locator('li[data-prompt]').filter({hasText:'Which pelican suits'})).toHaveAttribute('data-cited','');
 await expect(page.locator('li[data-prompt] .bubble--user').filter({hasText:'Which pelican suits'})).toBeInViewport();
});

// #5304: a chat marked Done, or archived by itself after a day, is found as before, and no one else's is.
test('a Conversation that was archived is found by its name and by its words, says so, and another person\'s is not',async({page})=>{
 const mine=randomUUID(), theirs=randomUUID(), at=Math.floor(Date.now()/1000)-9*86400;
 for(const [id,person,first] of [[mine,contributor,'Umbrella stand prices'],[theirs,'20000000-0000-0000-0000-000000000001','Umbrella of the owner']]) {
  fake.settings.sessions.set(`session-${id}`,{profile,messages:[{role:'user',content:first,timestamp:at},{role:'assistant',content:'The marquee costs less on Tuesday.',finish_reason:'stop',timestamp:at+60}]});
  fake.settings.archivedSessions.add(`${profile}:session-${id}`);
  await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at) values ('${id}','${company}','${person}','${lead}','Lead','session-${id}',now()-interval '9 days')`);
 }
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await field.fill('umbrella');
 const named=page.getByRole('group',{name:'Conversations'}).getByRole('option');
 await expect(named).toHaveCount(1);
 await expect(named).toContainText('Umbrella stand prices');
 await expect(named).toContainText('Archived · Lead');
 await field.fill('marquee');
 const said=page.getByRole('group',{name:'In messages'}).getByRole('option');
 await expect(said).toHaveCount(1);
 await expect(said).toContainText('Umbrella stand prices');
 await expect(said).toContainText('Archived · The marquee costs less');
 await page.keyboard.press('Enter');
 await expect(page.locator('li[data-reply]').filter({hasText:'The marquee costs less'})).toHaveAttribute('data-cited','');
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${mine}$`));
});

// #2943: the Engine finds a word inside a tool's output too, its snippet the tool's raw JSON. The box lists no such match:
// the search ends with nothing found, and no raw output is drawn.
test('a word found only inside a tool\'s output shows no raw JSON under "In messages"',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await field.fill('briefing');
 await expect(page.getByRole('dialog',{name:'Search'}).getByRole('strong')).toHaveText('Nothing matches “briefing”');
 expect(fake.settings.managementRequests.some(request=>request.path==='/api/plugins/gtmworks/session-searches'&&request.body?.q==='briefing'),
  'the Engine was asked, and its match was inside the tool\'s output').toBe(true);
 await expect(page.getByRole('group',{name:'In messages'})).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Search'})).not.toContainText('bytes_written');
});

// #3285: the Engine finds a word inside an assistant's tool call too, with role `assistant` and the call's raw JSON as
// its snippet. The box lists no such match either: nothing found, and none of the call drawn.
test('a word found only inside an assistant\'s tool call shows no raw JSON under "In messages"',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await field.fill('weasyprint');
 await expect(page.getByRole('dialog',{name:'Search'}).getByRole('strong')).toHaveText('Nothing matches “weasyprint”');
 expect(fake.settings.managementRequests.some(request=>request.path==='/api/plugins/gtmworks/session-searches'&&request.body?.q==='weasyprint'),
  'the Engine was asked, and its match was inside the assistant\'s tool call').toBe(true);
 await expect(page.getByRole('group',{name:'In messages'})).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Search'})).not.toContainText('whoami');
 await expect(page.getByRole('dialog',{name:'Search'})).not.toContainText('"arguments"');
});

// #1551: a profile whose Engine does not answer leaves everything else working, with the note the box gives.
test('when the Engine does not answer, names and views still show and the box says messages could not be searched',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 fake.settings.sessionSearchStatus=503;
 try {
  await pressSearchKey(page);
  const field=page.getByRole('combobox',{name:'Search'});
  await field.fill('reels');
  await expect(page.getByText('Messages could not all be searched just now.')).toBeAttached();
  await field.fill('launch week');
  await expect(page.getByRole('option',{name:/Launch-week report/})).toBeVisible();
  await expect(page.getByText('Messages could not all be searched just now.')).toBeAttached();
  await field.fill('board');
  await expect(page.getByRole('option',{name:/Kanban board/})).toBeVisible();
  await field.fill('new task');
  await expect(page.getByRole('option',{name:/New task/})).toBeVisible();
  await field.fill('account');
  await expect(page.getByRole('option',{name:/Your account/})).toBeVisible();
 } finally { fake.settings.sessionSearchStatus=null; }
});

test('a Viewer is offered no writing action',async({page})=>{
 await asPerson(page,'viewer@example.com','20000000-0000-0000-0000-000000000004');
 // The top bar's search box (#3701), which opens the one search.
 await page.getByRole('button',{name:/^Search or jump to/}).click();
 const field=page.getByRole('combobox',{name:'Search'});
 await expect(field).toBeFocused();
 await field.fill('new');
 await expect(page.getByRole('status').filter({hasText:'Nothing matches “new”'})).toBeAttached();
 await expect(page.getByRole('option')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/^Ask /})).toHaveCount(0);
 await field.fill('board');
 await expect(page.getByRole('option',{name:/Kanban board/})).toBeVisible();
});

// #3701: the box finds the Company's people, and a person opens at their own row of Settings › Members, which takes the
// focus there (lib/command-search.mjs: `#member-<id>`).
test('Ctrl K finds a Member by their name and opens their row in Settings › Members',async({page})=>{
 await asPerson(page,'omar@example.com','20000000-0000-0000-0000-000000000001');
 await pressSearchKey(page);
 await page.getByRole('combobox',{name:'Search'}).fill('مراجع');
 const found=page.getByRole('option',{name:/مراجع/});
 await expect(found).toHaveAttribute('aria-selected','true');
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(new RegExp(`section=members#member-${contributor}$`));
 await expect(page.locator(`#member-${contributor}`)).toBeFocused();
 await expect(page.locator(`#member-${contributor}`)).toContainText('مراجع');
});
