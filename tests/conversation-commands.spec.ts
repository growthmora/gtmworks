import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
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
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${contributor}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}');
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const fresh=async(person:string)=>{
 const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${agent}','Ads',null)`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const list=(page:Page)=>page.getByRole('listbox',{name:'Commands and Skills'});
const ran=()=>(fake.settings.chat.ran as {method:string,name:string,arg:string}[]).map(({method,name,arg})=>`${method} ${name}${arg?` ${arg}`:''}`);

test('a Contributor gets only what their Role allows, picks a Skill from "/" and it runs; a Skill added shows with no restart',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(contributor);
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
 // The Engine may answer the catalogue from before a Skill was added (#5068): the open list gets it all the same.
 await box(page).fill('');
 fake.settings.skills.get(profile)!.set('weekly-digest',skill('weekly-digest','Write the weekly digest','REPLY Written.'));
 fake.settings.chat.oldCatalog=['launch-report','brand-voice-check'];
 await box(page).fill('/');
 await expect(shown.getByRole('option',{name:/\/weekly-digest/})).toBeVisible({timeout:20000});
 expect(fake.settings.chat.oldCatalog,'the older catalogue was the one that opened it').toBeNull();
 // The Skill just run is the most used, by the Engine's own count of its use, first while nothing is typed after "/".
 await expect(shown.locator('.menu__label').first()).toHaveText('Most used');
 // Nothing starts with the letters: the list says so, and Enter sends the words as they are.
 await box(page).fill('/zzz');
 await expect(shown.getByText('No command or Skill starts with “/zzz”')).toBeVisible();
});

// #5068: the Engine writes the message /plan sends (agent/plan_prompt.py); the thread shows the words typed.
test('/plan reads as the person typed it, before and after a reload, never as the Engine\'s prompt',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await run(page,'/plan the launch week');
 const mine=page.locator('.msg[data-author=person] .bubble');
 await expect(mine).toHaveText(['/plan the launch week'],{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(1,{timeout:20000});
 await page.reload();
 await expect(mine).toHaveText(['/plan the launch week'],{timeout:20000});
 // Nor is the chat named by it, in the list, its tab or its header: only the fake's own reply repeats those words.
 await expect(page.locator(':text("plan mode"):not(.msg *)')).toHaveCount(0);
});

test('a command typed by hand that the Role does not allow says who can run it, and Send stays off until it is removed',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(contributor); const before=ran().length;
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
 await box(page).fill('/fast');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('/fast is not open in gtmworks yet.')).toBeVisible({timeout:20000});
 // /model opens a control a Manager and an Administrator alone have (#5604, tests/conversation-choice.spec.ts).
 await box(page).fill('/model');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('Only Managers and Administrators can run /model.')).toBeVisible({timeout:20000});
 expect(ran().length,'nothing refused reached the Engine').toBe(before);
});

test('an Administrator runs a command: its words are one quiet line of the thread; and a command cannot go with an attachment',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 // Refused for everyone is refused for an Administrator too.
 await box(page).fill('/update');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('/update is not run from gtmworks.')).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'Remove /update'}).click();
 fake.settings.chat.outputs.set('version','Hermes Agent v1.1.0');
 await box(page).fill('/version');
 await expect(list(page).getByRole('option',{name:/\/version$/})).toBeVisible({timeout:20000});
 await box(page).press('Enter');
 await expect(box(page)).toHaveValue('/version ');
 await box(page).press('Enter');
 const line=page.locator('li.turn--note[data-command="/version"]');
 await expect(line).toContainText('Hermes Agent v1.1.0',{timeout:20000});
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
 const conversation=await fresh(contributor);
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
 // /pause runs on the Engine's socket and waits for the design of a stop (#5535): hidden. /skills approve is a Manager's.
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
 const [row]=await laneRowsAsync(`select person_id,agent_id from public.conversations where id='${made}'`);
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
 await laneRunAsync(`update public.people set language='en' where id='${manager}'`);
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}') on conflict do nothing`);
 const conversation=await fresh(manager);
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

// #4828: an Agent's new chat lists and runs the same, and its first message may be one.
const newChat=async(page:Page,email:string)=>{ await signIn(page,email,`/c/rs-learning/chat/${agent}`); await expect(box(page)).toBeVisible({timeout:20000}); };
const conversationsOf=async(person:string)=>(await laneRowsAsync(`select id from public.conversations where person_id='${person}' and agent_id='${agent}' order by id`)).map(row=>row.id as string);

test('in an Agent\'s new chat a Contributor sees its Skills and their Role\'s commands, and a Skill sent first starts the Conversation',async({page})=>{
 test.setTimeout(120000);
 await newChat(page,'reviewer@example.com');
 await box(page).fill('/');
 const shown=list(page);
 await expect(shown.getByRole('option',{name:/\/launch-report/})).toBeVisible({timeout:20000});
 await expect(shown.getByRole('option',{name:/\/plan$/})).toBeVisible();
 // None above their Role, and none with nothing to act on in a chat with no message.
 for(const name of ['/cron','/loop','/config','/model','/undo','/retry','/title']) await expect(shown.getByRole('option',{name:new RegExp(`${name}$`)})).toHaveCount(0);
 // A Skill added to the Agent is in it the next time it opens, with no restart.
 fake.settings.skills.get(profile)!.set('press-kit',skill('press-kit','Write the press kit','REPLY The press kit is written.'));
 await box(page).fill('');
 await box(page).fill('/press');
 await expect(shown.getByRole('option',{name:/\/press-kit/})).toBeVisible({timeout:20000});
 await box(page).press('Enter');
 await expect(page.locator('.boxchips .rchip')).toHaveText('/press-kit');
 await box(page).fill('for March');
 await box(page).press('Enter');
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveText(/The press kit is written\./,{timeout:20000});
 await expect(page.locator('.msg[data-author=person] .bubble')).toHaveText(['/press-kit for March']);
 // Run once, as the Skill, never sent as plain words.
 expect(ran().filter(each=>each.includes('press-kit'))).toEqual(['command.dispatch press-kit for March']);
});

test('/bundles opened from the Learning tab\'s link says its answer in the new chat and leaves no Conversation; a refused one keeps its words',async({page})=>{
 test.setTimeout(120000);
 fake.settings.chat.outputs.set('bundles','No skill bundles installed.');
 const before=await conversationsOf(contributor);
 // Signed in first: the way back from sign-in keeps no `say`.
 await newChat(page,'reviewer@example.com');
 await page.goto(`/c/rs-learning/chat/${agent}?say=bundles`);
 await expect(box(page)).toHaveValue('/bundles',{timeout:20000});
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(noteOf(page,'/bundles')).toContainText('No skill bundles installed.',{timeout:20000});
 await expect(noteOf(page,'/bundles')).toBeInViewport();
 await expect(page).toHaveURL(new RegExp(`/chat/${agent}$`));
 expect(ran().at(-1)).toBe('slash.exec bundles');
 expect(await conversationsOf(contributor)).toEqual(before);
 await run(page,'/cron list');
 await expect(page.getByText('Only Managers and Administrators can run /cron.')).toBeVisible({timeout:20000});
 await expect(box(page)).toHaveValue('/cron list');
 await run(page,'/undo');
 await expect(page.getByText('/undo has nothing to act on yet. Send a first message, then use it.')).toBeVisible({timeout:20000});
 expect(ran().at(-1),'nothing refused reached the Engine').toBe('slash.exec bundles');
 // The chat goes on: its first message starts the one Conversation, with the answer still above it.
 await run(page,'REPLY Started.');
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveText(/Started\./,{timeout:20000});
 await expect(noteOf(page,'/bundles')).toBeVisible();
 expect(await conversationsOf(contributor)).toHaveLength(before.length+1);
});

test('the Routines tab\'s check-in, sent from the new chat, sets the loop on a Conversation of its own, which opens with what it answered',async({page})=>{
 test.setTimeout(120000);
 const before=await conversationsOf(manager);
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}') on conflict do nothing`);
 await newChat(page,'manager@example.com');
 await page.goto(`/c/rs-learning/chat/${agent}?say=heartbeat`);
 await expect(box(page)).toHaveValue('/loop --later --forever ',{timeout:20000});
 await run(page,'/loop --later --forever 1h check the inbox');
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 await expect(noteOf(page,'/loop')).toContainText('Loop set',{timeout:20000});
 // The Engine has begun no Turn there: the chat is empty, not one that could not be read.
 await expect(page.locator('.convo-status')).toHaveCount(0);
 expect(await conversationsOf(manager)).toHaveLength(before.length+1);
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(page.locator('.convo-status')).toHaveCount(0);
 await run(page,'/loop status');
 await expect(noteOf(page,'/loop')).toContainText('check the inbox',{timeout:20000});
});

// #5390: the side question's answer comes while the reply is written, and stands where the person looks.
test('the answer to a side question asked while a long reply is written stands under it, in sight, and stays under it once it is stored',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 const long=Array.from({length:60},(_,at)=>`Day ${at+1}: open at nine, set three roasts on the table and greet each guest by name.`).join(' ');
 await box(page).fill(`Plan the month.\nPARTIAL ${long}\nHOLD\nREPLY ${long}`); await box(page).press('Enter');
 const live=page.locator('li[data-live]');
 await expect(live).toContainText('Day 60',{timeout:30000});
 // No Escape before Enter, as `run` presses: with no list open it stops the reply that is being written.
 await box(page).fill('/btw How many guests came last year?'); await box(page).press('Enter');
 const note=noteOf(page,'/btw');
 await expect(note).toContainText('How many guests came last year?',{timeout:20000});
 await expect(note).toBeInViewport();
 const under=async(turn:typeof live)=>(await note.boundingBox())!.y>=(await turn.boundingBox())!.y+(await turn.boundingBox())!.height-1;
 expect(await under(live)).toBe(true);
 const chat=[...fake.settings.chat.live.values()].find((each:{running?:boolean})=>each.running) as {live:string};
 fake.settings.chat.release(chat.live);
 await expect(live).toHaveCount(0,{timeout:20000});
 const reply=page.locator('.msg[data-author=agent]').filter({hasText:'Day 60'});
 await expect(reply).toHaveCount(1);
 await expect.poll(()=>under(reply)).toBe(true);
 await expect(note).toBeInViewport();
});

// #5571: /moa writes the bare words as the message, so the page draws those: one message, never the typed line beside the
// Engine's row of it.
const people=(page:Page)=>page.locator('.msg[data-author=person] .bubble');
const release=()=>{ const chat=[...fake.settings.chat.live.values()].find((each:{running?:boolean})=>each.running) as {live:string}; expect(fake.settings.chat.release(chat.live)).toBe(true); };

test('a command sent while the Agent works is drawn once: as it waits, once its Turn begins and after a reload',async({page,context})=>{
 test.setTimeout(240000);
 await signIn(page,'reviewer@example.com','/c/rs-learning');
 for(const [typed,drawn] of [['/plan the spring sale','/plan the spring sale'],['/learn how we greet a guest','/learn how we greet a guest'],['/blueprint morning-brief','/blueprint morning-brief'],['/launch-report for April','/launch-report for April']]) {
  await test.step(typed,async()=>{
   const conversation=await fresh(contributor);
   await page.goto(`/c/rs-learning/conversations/${conversation}`);
   await commandsReady(page);
   await box(page).fill('Write the copy.\nPARTIAL The copy\nHOLD\nREPLY The copy.'); await box(page).press('Enter');
   await expect(page.locator('li[data-live]')).toContainText('The copy',{timeout:30000});
   const other=await context.newPage(); await other.goto(`/c/rs-learning/conversations/${conversation}`);
   await expect(other.locator('li[data-live]')).toContainText('The copy',{timeout:30000});
   // No Escape before Enter, as `run` presses: with no list open it stops the reply that is being written.
   await box(page).fill(typed); await box(page).press('Enter');
   for(const on of [page,other]) {
    await expect(on.locator('.msg.is-queued')).toContainText('It’ll read this after the current reply',{timeout:20000});
    await expect(people(on)).toHaveText([/^Write the copy\./,drawn]);
   }
   // The session's own read, which holds the waiting row, draws the same.
   await page.reload();
   await expect(page.locator('.msg.is-queued')).toHaveCount(1,{timeout:20000});
   await expect(people(page)).toHaveText([/^Write the copy\./,drawn]);
   await other.close();
   release();
   await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(2,{timeout:30000});
   await expect(people(page)).toHaveText([/^Write the copy\./,drawn]);
   await page.reload();
   await expect(people(page)).toHaveText([/^Write the copy\./,drawn],{timeout:20000});
  });
 }
});

test('/moa sent while the Agent is idle is one message with its notice, through its Turn and after it, and the same words sent twice are two',async({page})=>{
 test.setTimeout(180000);
 const conversation=await fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 const typed='/moa Pick one.\nPARTIAL The second\nHOLD\nREPLY The second.';
 for(const count of [1,2]) {
  const mine=Array.from({length:count},()=>/^Pick one\./);
  await run(page,typed);
  await expect(page.locator('li[data-live]')).toContainText('The second',{timeout:30000});
  await expect(noteOf(page,'/moa')).toHaveCount(count);
  await expect(people(page)).toHaveText(mine);
  release();
  await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(count,{timeout:30000});
  await expect(people(page)).toHaveText(mine);
 }
 await page.reload();
 await expect(people(page)).toHaveText([/^Pick one\./,/^Pick one\./],{timeout:20000});
});

// #5574: the Engine would spend /moa's model on the reply being written, so it is not sent then.
test('/moa sent while the Agent works says to stop the reply first, sends nothing and leaves its words in the box, and goes once the reply ended',async({page})=>{
 test.setTimeout(180000);
 const conversation=await fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await box(page).fill('Write the copy.\nPARTIAL The copy\nHOLD\nREPLY The copy.'); await box(page).press('Enter');
 await expect(page.locator('li[data-live]')).toContainText('The copy',{timeout:30000});
 const typed='/moa Pick one.\nREPLY The second.'; const before=ran().length;
 await box(page).fill(typed); await box(page).press('Enter');
 await expect(noteOf(page,'/moa')).toContainText('Stop the reply first, then run /moa again.',{timeout:20000});
 await expect(box(page)).toHaveValue(typed);
 await expect(people(page)).toHaveText([/^Write the copy\./]);
 expect(ran().length,'the Engine was asked nothing').toBe(before);
 release();
 await expect(page.locator('li[data-live]')).toHaveCount(0,{timeout:30000});
 await box(page).press('Enter');
 await expect(noteOf(page,'/moa').last()).toContainText('MoA one-shot queued with preset default',{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText('The second.',{timeout:30000});
 await expect(people(page)).toHaveText([/^Write the copy\./,/^Pick one\./]);
});

test('the same command waiting twice behind a reply is two messages, with no reload',async({page})=>{
 test.setTimeout(180000);
 const conversation=await fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await box(page).fill('Write the copy.\nPARTIAL The copy\nHOLD\nREPLY The copy.'); await box(page).press('Enter');
 await expect(page.locator('li[data-live]')).toContainText('The copy',{timeout:30000});
 const mine=people(page).filter({hasText:/^\/plan the spring sale$/});
 for(const count of [1,2]) {
  await box(page).fill('/plan the spring sale'); await box(page).press('Enter');
  await expect(mine).toHaveCount(count,{timeout:20000});
  await expect(page.locator('.msg.is-queued')).toHaveCount(count);
 }
 // The Engine runs what waits as one Turn (docs/engine-probes/conversation-socket.md 24.9).
 release();
 await expect(page.locator('.msg.is-queued')).toHaveCount(0,{timeout:30000});
});

// #5585: the Engine keeps what waited together as one row, which holds each command's whole prompt.
test('two /plan messages that waited together are drawn as typed once their Turn ended, with nothing of the Engine\'s prompt',async({page})=>{
 test.setTimeout(180000);
 const conversation=await fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await box(page).fill('Write the copy.\nPARTIAL The copy\nHOLD\nREPLY The copy.'); await box(page).press('Enter');
 await expect(page.locator('li[data-live]')).toContainText('The copy',{timeout:30000});
 for(const [at,typed] of ['/plan the spring sale','/plan the summer sale'].entries()) {
  await box(page).fill(typed); await box(page).press('Enter');
  await expect(page.locator('.msg.is-queued')).toHaveCount(at+1,{timeout:20000});
 }
 release();
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(2,{timeout:30000});
 for(const again of [false,true]) {
  if(again) await page.reload();
  await expect(people(page).filter({hasText:'/plan the spring sale'})).toHaveCount(1,{timeout:20000});
  await expect(people(page).filter({hasText:'/plan the summer sale'})).toHaveCount(1);
  await expect(people(page).filter({hasText:/PLAN MODE|Write the plan for an implementer/})).toHaveCount(0);
 }
});

test('/moa as a new chat\'s first message is one message, with its notice',async({page})=>{
 test.setTimeout(120000);
 await newChat(page,'reviewer@example.com');
 await run(page,'/moa Pick one.\nPARTIAL The second\nHOLD\nREPLY The second.');
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 await expect(page.locator('li[data-live]')).toContainText('The second',{timeout:30000});
 await expect(people(page)).toHaveText([/^Pick one\./]);
 await expect(noteOf(page,'/moa')).toContainText('MoA one-shot queued with preset default');
 release();
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveText(/The second\./,{timeout:30000});
 await expect(people(page)).toHaveText([/^Pick one\./]);
 await page.reload();
 await expect(people(page)).toHaveText([/^Pick one\./],{timeout:20000});
});

// #5640: a command's answer of many lines (/context's) reads as the Engine laid it out wherever a command runs. A Team
// chat drew it as one paragraph, its page never loading the line's rules, and a phone centred each of its lines.
test('a long command answer keeps its lines in a Team chat and a Conversation, read from their start at both widths',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(contributor);
 fake.settings.chat.outputs.set('context','Conversation: 2 messages\n  user: 1, assistant: 1\nModel: fake-model\nProvider: auto\n\nContext window: 19,924 / 128,000 tokens (16%)');
 await signIn(page,'reviewer@example.com',`/c/rs-learning/team/${agent}`);
 for(const path of [`/c/rs-learning/team/${agent}`,`/c/rs-learning/conversations/${conversation}`]) {
  // A full load each time: what one page loaded must not stand in for the other's.
  await page.setViewportSize({width:1440,height:900});
  await page.goto(path);
  await commandsReady(page);
  await run(page,'/context');
  const out=noteOf(page,'/context').locator('.turn-note__out');
  await expect(out).toContainText('Context window',{timeout:20000});
  // A Contributor reads no chat's model or Provider (#5604).
  await expect(out).not.toContainText('fake-model');
  await expect(out).not.toContainText('Provider');
  for(const width of [1440,390]) {
   await page.setViewportSize({width,height:width===390?844:900});
   await expect(out,`${path} at ${width}`).toHaveCSS('white-space','pre-wrap');
   await expect(out,`${path} at ${width}`).toHaveCSS('text-align','start');
  }
 }
});

// The box's parts and a message's are drawn by every chat, so their rules come with the shell: a Team chat or a new chat
// loaded on its own never loaded app/conversation.css. A phone then drew a Team chat's React sheet as a bare box in the
// corner, a picked Skill's chip and what can follow a command unstyled, and a message's "⋯" menu out of place.
test('a new chat and a Team chat loaded on their own draw the box\'s parts and a message\'s sheet as a Conversation does',async({page})=>{
 test.setTimeout(150000);
 await newChat(page,'reviewer@example.com');
 const chatPath=new URL(page.url()).pathname,teamPath=chatPath.replace('/chat/','/team/');
 const chip=page.locator('.boxchips .rchip');
 for(const path of [chatPath,teamPath]) {
  for(const width of [1440,390]) {
   await page.setViewportSize({width,height:width===390?844:900});
   // A full load each time: what one page loaded must not stand in for the other's.
   await page.goto(path);
   await commandsReady(page);
   // What can follow a command: a Team chat completes none of a Contributor's.
   if(path===chatPath) {
    await box(page).fill('/skills ');
    await expect(page.locator('.menu__syn'),`${path} at ${width}`).toHaveCSS('display','flex',{timeout:20000});
   }
   await box(page).fill('/laun');
   await expect(list(page).getByRole('option',{name:/\/launch-report/})).toBeVisible({timeout:20000});
   await box(page).press('Enter');
   // A phone's chip is taller, for the finger.
   if(width===390) await expect(chip,`${path} at ${width}`).toHaveCSS('height','32px');
   await page.getByRole('button',{name:'Remove /launch-report'}).click();
  }
 }
 // The Team chat, still at a phone's width: a reply's "⋯" menu is placed by its button, and React opens a sheet.
 await box(page).fill('Hello from the Team chat');
 await box(page).press('Escape');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 const row=page.locator('li.msg[data-author=agent]:not([data-live])').last();
 await expect(row).toBeVisible({timeout:30000});
 await row.locator('.bubble').click();
 await expect(row.locator('.mact-more')).toHaveCSS('position','relative');
 await row.getByRole('button',{name:'React',exact:true}).click();
 await expect(page.locator('.psheet[open]')).toHaveCSS('display','grid');
});
