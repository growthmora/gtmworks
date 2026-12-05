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
