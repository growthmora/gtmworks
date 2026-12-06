import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1501 (spec #1460 story 51; design-reference-conversation: 2-commands-skills-search, "“@” and references"): "@" in a
// private Conversation lists the files and folders of the Agent's own work folder, narrowed as the person types; one
// picked is a chip in the box; sent, the file reaches the Agent as context (staged on the Engine with its own
// file.attach, lib/conversation-references.mjs) and the reply uses it. A link stays `@url:`, which the Engine fetches. A
// path outside the Agent's own folder is neither offered nor accepted, and @git, @diff and @staged are not offered. The
// fake Engine expands a reference as the pinned one does (tests/fake-hermes-socket.mjs). Every wait is for something
// drawn or recorded, never a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const agent=randomUUID();
const profile=`ag-${agent.replaceAll('-','')}`;
const companyProfile=`co-${company.replaceAll('-','')}`;
// The Agent's own folder of the Company's work folder, as the Engine's mount of it lists it (#395).
const work=`/opt/data/work/${profile}`;
const at=Date.parse('2026-11-18T09:37:00Z')/1000;
const brief='Spring launch brief.\nREPLY The brief asks for a spring launch.';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const each of [profile,companyProfile]) fake.settings.profiles.set(each,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.files.set(work,[{name:'plans',isFolder:true,mtime:at},{name:'brief.md',size:Buffer.byteLength(brief),mtime:at+60},{name:'budget.csv',size:12,mtime:at}]);
 fake.settings.files.set(`${work}/plans`,[{name:'q3.md',size:9,mtime:at}]);
 fake.settings.fileBytes.set(`${work}/brief.md`,{body:brief,type:'text/markdown'});
 query(`update public.people set language='en' where id='${contributor}'`);
 query(`do $$ begin
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.agent_profiles(agent_id,company_id) values ('${agent}','${company}');
  insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values ('${agent}','${company}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${companyProfile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}');
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const fresh=()=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${contributor}','${agent}','Ads',null)`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const list=(page:Page)=>page.getByRole('listbox',{name:'Files, folders, links, images and tools'});
const prompts=()=>fake.settings.chat.prompts as string[];

test('typing @ lists the work folder and narrows; a file picked is a chip, and the Agent\'s reply uses it; a link is fetched by the Engine',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await box(page).fill('@');
 const shown=list(page);
 await expect(shown.getByRole('option',{name:/brief\.md/})).toBeVisible({timeout:20000});
 await expect(shown.getByRole('option',{name:/plans/})).toBeVisible();
 await expect(shown.getByText('Files',{exact:true})).toBeVisible();
 await expect(shown.getByText('Folders',{exact:true})).toBeVisible();
 // @git, @diff and @staged are not offered, whatever is typed.
 for(const typed of ['@','@git','@di','@sta']) {
  await box(page).fill(typed);
  await expect(shown.getByRole('option',{name:/^(git|diff|staged)\b/i})).toHaveCount(0);
 }
 // Typing narrows; a folder's own files are listed after its "/".
 await box(page).fill('@bri');
 await expect(shown.getByRole('option',{name:/brief\.md/})).toBeVisible({timeout:20000});
 await expect(shown.getByRole('option',{name:/budget\.csv/})).toHaveCount(0);
 await box(page).fill('@plans/');
 await expect(shown.getByRole('option',{name:/q3\.md/})).toBeVisible({timeout:20000});
 await box(page).fill('@bri');
 await expect(shown.getByRole('option',{name:/brief\.md/})).toBeVisible({timeout:20000});
 await box(page).press('Enter');
 await expect(page.getByLabel('File brief.md',{exact:true})).toBeVisible();
 await expect(box(page)).toHaveValue('');
 // A link typed after "@" is one choice: the Engine fetches the page.
 fake.settings.chat.pages.set('https://example.com/launch','The launch page says April.');
 await box(page).fill('@https://example.com/launch');
 await expect(shown.getByRole('option',{name:/example\.com\/launch/})).toBeVisible({timeout:20000});
 await box(page).press('Enter');
 await expect(page.getByLabel('Link example.com/launch',{exact:true})).toBeVisible();
 await box(page).fill('what does it ask?');
 await box(page).press('Enter');
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveText(/The brief asks for a spring launch\./,{timeout:20000});
 // The Agent read the file's words and the page the Engine fetched.
 expect(prompts().at(-1)).toContain('Spring launch brief.');
 expect(prompts().at(-1)).toContain('The launch page says April.');
 expect(fake.settings.chat.fetched).toContain('https://example.com/launch');
 // The person's message draws the references as chips above their words, also after a reload.
 const mine=page.locator('.msg[data-author=person]');
 await expect(mine.locator('.msg-refs .rchip')).toHaveText(['brief.md','example.com/launch']);
 await expect(mine.locator('.bubble')).toHaveText('what does it ask?');
 await page.reload();
 await expect(mine.locator('.msg-refs .rchip')).toHaveText(['brief.md','example.com/launch'],{timeout:20000});
});

test('a path outside the Agent\'s own work folder is not offered nor accepted, and @diff typed by hand is refused',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh(); const before=prompts().length;
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 // "@" never lists what is above the Agent's own folder.
 await box(page).fill('@../');
 await expect(list(page).getByRole('option',{name:/\.\.\//})).toHaveCount(0);
 await box(page).fill('@file:../other/MEMORY.md read this');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('Only files and folders inside the agent’s own work folder can be added with @.')).toBeVisible({timeout:20000});
 await expect(box(page)).toHaveValue('@file:../other/MEMORY.md read this');
 await box(page).fill('@file:/etc/passwd read this');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('Only files and folders inside the agent’s own work folder can be added with @.')).toBeVisible({timeout:20000});
 await box(page).fill('@diff please');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await expect(page.getByText('@git, @diff and @staged aren’t open in gtmworks yet.')).toBeVisible({timeout:20000});
 expect(prompts().length,'nothing refused reached the Engine').toBe(before);
});
