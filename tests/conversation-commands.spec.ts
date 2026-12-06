import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1490 (ADR 0046 items 5 and 6; design-reference-conversation: 2-commands-skills-search): "/" in a private Conversation
// lists the Engine's commands the person's Role allows and the Agent's Skills, as gtmworks filtered them
// (lib/engine-commands.mjs). A Skill picked from it is a chip and runs as the Conversation's next Turn; a Skill added to
// the Agent is in the list the next time it opens, with no restart; a command the Role does not allow, typed by hand,
// comes back with the line that says who can run it; a command's words are one quiet line of the thread; and a command
// cannot go with an attachment. The fake Engine answers as the pinned one did (docs/engine-probes/conversation-socket.md,
// 5.6 to 5.13). Every wait is for something drawn or recorded, never a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const skill=(name:string,description:string,body:string)=>`---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.skills.set(profile,new Map([['launch-report',skill('launch-report','Write the launch report','REPLY The launch report is written.')]]));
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

const fresh=(person:string)=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${agent}','Ads',null)`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const list=(page:Page)=>page.getByRole('listbox',{name:'Commands and Skills'});
const ran=()=>(fake.settings.chat.ran as {method:string,name:string,arg:string}[]).map(({method,name,arg})=>`${method} ${name}${arg?` ${arg}`:''}`);

test('a Contributor gets only what their Role allows, picks a Skill from "/" and it runs; a Skill added shows with no restart',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await box(page).fill('/');
 const shown=list(page);
 await expect(shown.getByRole('option',{name:/\/launch-report/})).toBeVisible({timeout:20000});
 // A writer's command is listed; a Manager's, an Administrator's, one refused for everyone and a hidden one are not.
 await expect(shown.getByRole('option',{name:/\/help$/})).toBeVisible();
 for(const name of ['/cron','/config','/update','/model','/yolo']) await expect(shown.getByRole('option',{name:new RegExp(`${name}$`)})).toHaveCount(0);
 await expect(shown.getByText('Commands',{exact:true})).toBeVisible();
 await expect(shown.getByText('Skills',{exact:true})).toBeVisible();
 // Typing narrows on the start of the code, the typed letters marked.
 await box(page).fill('/laun');
 await expect(shown.getByRole('option')).toHaveCount(1);
 await expect(shown.locator('mark.hl')).toHaveText('laun');
 await box(page).press('Enter');
 await expect(page.locator('.boxchips .rchip')).toHaveText('/launch-report');
 await expect(box(page)).toHaveValue('');
 // Backspace at the start of the words takes the chip out; picking the Skill again puts it back.
 await box(page).press('Backspace');
 await expect(page.locator('.boxchips')).toHaveCount(0);
 await box(page).fill('/laun');
 await box(page).press('Enter');
 await expect(page.locator('.boxchips .rchip')).toHaveText('/launch-report');
 await box(page).fill('for March');
 // The picked Skill is kept with the unsent words: the page opened again brings back "/launch-report for March".
 await page.reload();
 await expect(box(page)).toHaveValue('/launch-report for March',{timeout:20000});
 await box(page).press('Enter');
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveText(/The launch report is written\./,{timeout:20000});
 await expect(page.locator('li[data-live]')).toHaveCount(0);
 // The person's message is the invocation they typed, never the Skill's whole message, and stays so after a reload.
 const mine=page.locator('.msg[data-author=person] .bubble');
 await expect(mine).toHaveText(['/launch-report for March']);
 await page.reload();
 await expect(mine).toHaveText(['/launch-report for March'],{timeout:20000});
 expect(ran()).toContain('command.dispatch launch-report for March');
 await expect(page.locator('.boxchips')).toHaveCount(0);
 // A Skill added to the Agent is in the list the next time it opens.
 fake.settings.skills.get(profile)!.set('brand-voice-check',skill('brand-voice-check','Check copy against the brand voice','REPLY Checked.'));
 await box(page).fill('/');
 await expect(shown.getByRole('option',{name:/\/brand-voice-check/})).toBeVisible({timeout:20000});
 // The Skill just run is the most used, by the Engine's own count of its use, first while nothing is typed after "/".
 await expect(shown.locator('.menu__label').first()).toHaveText('Most used');
 // Nothing starts with the letters: the list says so, and Enter sends the words as they are.
 await box(page).fill('/zzz');
 await expect(shown.getByText('No command or Skill starts with “/zzz”')).toBeVisible();
});

test('a command typed by hand that the Role does not allow says who can run it, and Send stays off until it is removed',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh(contributor); const before=ran().length;
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await box(page).fill('/cron list');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('Only Managers and Administrators can run /cron.')).toBeVisible({timeout:20000});
 await expect(box(page)).toHaveValue('/cron list');
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Remove /cron'}).click();
 await expect(box(page)).toHaveValue('list');
 // A hidden command is refused for everyone, and says it is not open yet.
 await box(page).fill('/model');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('/model is not open in gtmworks yet.')).toBeVisible({timeout:20000});
 expect(ran().length,'nothing refused reached the Engine').toBe(before);
});

test('an Administrator runs a command: its words are one quiet line of the thread; and a command cannot go with an attachment',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 // Refused for everyone is refused for an Administrator too.
 await box(page).fill('/update');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('/update is not run from gtmworks.')).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'Remove /update'}).click();
 fake.settings.chat.outputs.set('version','Hermes Agent v0.23.0');
 await box(page).fill('/version');
 await expect(list(page).getByRole('option',{name:/\/version$/})).toBeVisible({timeout:20000});
 await box(page).press('Enter');
 await expect(box(page)).toHaveValue('/version ');
 await box(page).press('Enter');
 const line=page.locator('li.turn--note[data-command="/version"]');
 await expect(line).toContainText('Hermes Agent v0.23.0',{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(0);
 await page.locator('.composer__file-input').setInputFiles({name:'brief.png',mimeType:'image/png',buffer:Buffer.from('89504e470d0a1a0a','hex')});
 await box(page).fill('/version');
 await expect(page.getByText('A command cannot be sent with an attachment.')).toBeVisible({timeout:20000});
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Remove the file'}).click();
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();
});

// #1502: Hermes's own commands of spec #1460 run from the box for the Role the commands file gives them, and each shows
// its result in the Conversation, as the fake Engine answers them from the probe's lines
// (docs/engine-probes/conversation-socket.md, lines 17.x).
const manager='20000000-0000-0000-0000-000000000002';
const run=async(page:Page,typed:string)=>{ await box(page).fill(typed); await box(page).press('Escape'); await box(page).press('Enter'); };
const noteOf=(page:Page,name:string)=>page.locator(`li.turn--note[data-command="${name}"]`);
// The box is ready for a command once "/" lists the commands its reader may run.
const commandsReady=async(page:Page)=>{ await expect(box(page)).toBeVisible({timeout:20000}); await box(page).fill('/'); await expect(list(page).getByRole('option',{name:/\/help$/})).toBeVisible({timeout:20000}); };

test('a Contributor runs Hermes\'s own commands: each shows its result in the Conversation; /pause and /skills are not theirs',async({page})=>{
 test.setTimeout(180000);
 const conversation=fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 // /whoami is gtmworks's own answer: the person's Role, never the Engine's local terminal.
 await run(page,'/whoami');
 await expect(noteOf(page,'/whoami')).toContainText('Your Role here is Contributor.',{timeout:20000});
 // /btw: the question and its answer, in one line; the Conversation keeps no message of it.
 await run(page,'/btw What did we decide on the budget?');
 await expect(noteOf(page,'/btw')).toContainText('What did we decide on the budget?',{timeout:20000});
 await expect(noteOf(page,'/btw')).toContainText('fake reply');
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(0);
 // /btw or /bg with nothing after it says what it needs.
 await run(page,'/btw');
 await expect(page.getByText('Write what you want after /btw.')).toBeVisible({timeout:20000});
 // /agents: what runs beside the Conversation, in the reader's words.
 fake.settings.chat.listedSubagents=[{subagent_id:'sa-1',goal:'Draft three ad headlines',status:'running',tool_count:2,depth:1}];
 fake.settings.chat.processes=[{session_id:'p1',command:'npm run render',status:'running'},{session_id:'p2',command:'ls',status:'exited'}];
 await run(page,'/agents');
 const agents=noteOf(page,'/agents');
 await expect(agents).toContainText('Sub-agents (1):',{timeout:20000});
 await expect(agents).toContainText('[running] Draft three ad headlines · tool calls: 2');
 await expect(agents).toContainText('Background processes (1):');
 await expect(agents).toContainText('npm run render');
 await expect(agents).not.toContainText('- ls');
 fake.settings.chat.listedSubagents=[]; fake.settings.chat.processes=[];
 // /bundles, /suggestions and /blueprint: the Engine's words.
 const said={bundles:'No skill bundles installed.',suggestions:'No suggested automations right now.',blueprint:'Automation Blueprints — `/blueprint <name>` and I\'ll ask you what I need:'};
 for(const [name,words] of Object.entries(said)) {
  fake.settings.chat.outputs.set(name,words);
  await run(page,`/${name}`);
  await expect(noteOf(page,`/${name}`)).toContainText(words,{timeout:20000});
 }
 // /plan runs as the Conversation's next Turn, drawn as the person typed it; /moa's Turn comes with its notice.
 // (The fake's /plan message names the task after its own words, as the Engine's does, so the fake model gives its own reply.)
 const replies=page.locator('.msg[data-author=agent]:not([data-live])');
 const repliedBefore=await replies.count();
 await run(page,'/plan a launch week');
 await expect(replies).toHaveCount(repliedBefore+1,{timeout:20000});
 await expect(page.locator('.msg[data-author=person] .bubble').last()).toHaveText('/plan a launch week');
 expect(ran()).toContain('slash.exec plan a launch week');
 await run(page,'/moa REPLY The second headline.');
 await expect(noteOf(page,'/moa')).toContainText('MoA one-shot queued with preset default',{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText('The second headline.',{timeout:20000});
 // /pause is the Engine's gateway's, run on no socket: hidden. /skills approve is a Manager's.
 await run(page,'/pause');
 await expect(page.getByText('/pause is not open in gtmworks yet.')).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'Remove /pause'}).click();
 const before=ran().length;
 await run(page,'/skills approve all');
 await expect(page.getByText('Only Managers and Administrators can run /skills.')).toBeVisible({timeout:20000});
 expect(ran().length,'the refused /skills reached no Engine').toBe(before);
 await page.getByRole('button',{name:'Remove /skills'}).click();
 // /bg: the prompt runs in a session of its own, a new Conversation of the person's, in their list, which opens.
 await run(page,'/bg REPLY Done in the background.');
 const bg=noteOf(page,'/bg');
 await expect(bg).toContainText('Running in the background as a new Conversation of yours.',{timeout:20000});
 const href=await bg.getByRole('link',{name:'Open it'}).getAttribute('href');
 const made=String(href).split('/').at(-1);
 const out=JSON.parse(query(`select person_id,agent_id from public.conversations where id='${made}'`));
 const [row]=Array.isArray(out)?out:out.rows;
 expect(row).toMatchObject({person_id:contributor,agent_id:agent});
 await expect(page.locator(`a[href="${href}"]`).nth(1)).toBeVisible({timeout:20000});
 await bg.getByRole('link',{name:'Open it'}).click();
 await expect(page).toHaveURL(new RegExp(`${String(href)}$`),{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(1,{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText('Done in the background.');
 // One opened while its task still runs follows it as any Turn, and draws the reply when the task is done, with no reload.
 await commandsReady(page);
 fake.settings.chat.holdBackground=true;
 try {
  await run(page,'/bg REPLY Finished while you watched.');
  const later=noteOf(page,'/bg').last();
  await expect(later).toContainText('Running in the background as a new Conversation of yours.',{timeout:20000});
  const opened=String(await later.getByRole('link',{name:'Open it'}).getAttribute('href'));
  await later.getByRole('link',{name:'Open it'}).click();
  await expect(page).toHaveURL(new RegExp(`${opened}$`),{timeout:20000});
  await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(0,{timeout:20000});
  // The Agent is shown working on it, with no Stop: nothing here stops a side task. A command run there meanwhile
  // leaves it followed.
  await expect(page.locator('li[data-live]')).toBeVisible({timeout:20000});
  await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0);
  await commandsReady(page);
  await run(page,'/agents');
  await expect(noteOf(page,'/agents')).toContainText('Nothing runs beside this Conversation',{timeout:20000});
  await expect(page.locator('li[data-live]')).toBeVisible();
  // A message sent there meanwhile is answered and drawn at once; the task is followed again after it.
  await box(page).fill('REPLY Mine came first.');
  await box(page).press('Enter');
  await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveText([/Mine came first\./],{timeout:20000});
  await expect(page.locator('li[data-live]')).toBeVisible({timeout:20000});
  expect(fake.settings.chat.release('bg')).toBe(true);
  await expect(page.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:'Finished while you watched.'})).toHaveCount(1,{timeout:20000});
 } finally { fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

test('a Manager reviews a held Skill with /skills and approves it: the Agent has it; /memory pending answers',async({page})=>{
 test.setTimeout(120000);
 query(`update public.people set language='en' where id='${manager}'`);
 query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}') on conflict do nothing`);
 const conversation=fresh(manager);
 const content=skill('weekly-recap','Write the weekly recap','REPLY The recap is written.');
 fake.settings.chat.pendingSkills.set('9f8e7d6c',{profile,name:'weekly-recap',content,summary:`create 'weekly-recap' — Write the weekly recap (${content.length} chars)`});
 await signIn(page,'manager@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await run(page,'/skills pending');
 const notes=noteOf(page,'/skills');
 await expect(notes.last()).toContainText("9f8e7d6c  create 'weekly-recap' — Write the weekly recap",{timeout:20000});
 await expect(notes.last()).not.toContainText('Processing skills command');
 await run(page,'/skills diff 9f8e7d6c');
 await expect(notes.last()).toContainText('description: Write the weekly recap',{timeout:20000});
 await run(page,'/skills approve 9f8e7d6c');
 await expect(notes.last()).toContainText('Approved 1 skills write(s).',{timeout:20000});
 // A second held write rejected is gone, and the Agent never has it.
 fake.settings.chat.pendingSkills.set('1a2b3c4d',{profile,name:'stale-recap',content,summary:"create 'stale-recap' — Write the weekly recap"});
 await run(page,'/skills reject 1a2b3c4d');
 await expect(notes.last()).toContainText("Rejected pending skills write '1a2b3c4d'.",{timeout:20000});
 expect(fake.settings.chat.pendingSkills.has('1a2b3c4d')).toBe(false);
 // The Agent has the Skill: "/" lists it.
 await box(page).fill('/weekly');
 await expect(list(page).getByRole('option',{name:/\/weekly-recap/})).toBeVisible({timeout:20000});
 await box(page).fill('/stale');
 await expect(list(page).getByRole('option',{name:/\/stale-recap/})).toHaveCount(0);
 await box(page).fill('');
 await run(page,'/memory pending');
 await expect(noteOf(page,'/memory')).toContainText('No pending memory writes.',{timeout:20000});
});
