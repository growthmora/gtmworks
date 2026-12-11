import { test, expect, freshSeed, type Page, laneRowsAsync } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';

// #882 (spec #864): what a person already used in a Conversation behaves as before on one whose messages are the
// Engine's. The main Agent opens a new Company's first Conversation with its own words and no person's message before
// them, and dictation fills the composer and sends as typing does. Each message is a Turn on the Engine's socket (#1511),
// which the fake Engine plays as the pinned release does (tests/fake-hermes-socket.mjs). The Agent's face while a Turn
// works is proved in tests/conversation-socket.spec.ts.
test.use({permissions:['microphone'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}});
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const profile=`co-${hex}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.pendingReads=0;
 fake.settings.transcriptionTranscript='Draft the launch note';
 fake.settings.profiles.set(profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{anthropic:'signed-in'},env:{OPENROUTER_API_KEY:'set'}} as never);
 // The Company holds a model key in its shared space, so it has a model (#422) and its OpenRouter models are offered (#620).
 fake.settings.profiles.set(`cs-${hex}`,{soul:'',provider:'openrouter',model:'openai/gpt-5.5',key:fake.settings.key,config:{},credentials:{},env:{OPENROUTER_API_KEY:'set'}} as never);
 query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) select id,'${profile}',true,true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/cs-${hex}/skills') on conflict do nothing;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const field=(page:Page)=>page.getByRole('textbox',{name:'Message'});
const turns=(page:Page)=>page.locator('.msg');
// An Enter before React hydrated the server-drawn box sends nothing and leaves the words in it (#1077, #1322): the press
// waits until the box has its handlers.
const send=async(page:Page,text:string)=>{
 await hydrated(field(page));
 await field(page).fill(text); await field(page).press('Enter');
};
const conversationOf=(page:Page)=>page.url().split('/').at(-1)!;

test('on a new Company the main Agent opens the first Conversation with its own message, and it stays first above the Owner\'s answer',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 const conversation=conversationOf(page);
 const opening=page.locator('.msg[data-author=agent]');
 await expect(opening).toHaveCount(1,{timeout:20000});
 await expect(opening).toContainText('I’m Lead, and I manage RS Learning’s team of agents.');
 await expect(opening).toContainText('What does RS Learning sell?');
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(0);
 // No message is kept in gtmworks: the row marks the Conversation, and it has no session before the Owner answers.
 expect(await laneRowsAsync(`select lead_opening,hermes_session_id from public.conversations where id='${conversation}'`)).toEqual([{lead_opening:true,hermes_session_id:null}]);
 expect(await laneRowsAsync(`select count(*)::int as n from public.conversation_messages where company_id='${company}'`)).toEqual([{n:0}]);
 // A reload, and Lead's chat again, go back to it until the Owner answers.
 await page.reload();
 await expect(opening).toHaveCount(1,{timeout:20000});
 await page.goto('/c/rs-learning/chat');
 await expect(page).toHaveURL(`/c/rs-learning/conversations/${conversation}`);

 await send(page,'We sell accounting courses\nREPLY Noted: accounting courses.');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Noted: accounting courses\./,{timeout:30000});
 // The opening stays first, before the Owner's answer and the reply; the session holds only those two.
 await page.reload();
 await expect(turns(page)).toHaveCount(3,{timeout:20000});
 await expect(turns(page).nth(0)).toContainText('What does RS Learning sell?');
 await expect(turns(page).nth(1)).toHaveText(/We sell accounting courses/);
 await expect(turns(page).nth(2)).toHaveText(/Noted: accounting courses\./);
 await send(page,'And the budget?\nREPLY Noted: the budget.');
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Noted: the budget.'})).toBeVisible({timeout:30000});
 // Once answered, Lead's chat is an empty chat again.
 await page.goto('/c/rs-learning/chat');
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat$/);
});

test('dictation fills the composer and sends as a typed message does',async({page})=>{
 test.setTimeout(120000);
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Hi Omar\./,{timeout:20000});
 const mic=page.locator('.composer__mic:not(.composer__live)');
 const at=(await mic.boundingBox())!;
 await page.mouse.move(at.x+at.width/2,at.y+at.height/2);
 await page.mouse.down();
 await expect(page.locator('.composer.is-rec')).toBeVisible();
 // The recorder's own clock reaches a second: it has recorded what the release will send, and the press is a hold (400 ms).
 await expect(page.locator('.composer__rec')).toContainText('0:01');
 await page.mouse.up();
 await expect(field(page)).toHaveValue('Draft the launch note');
 await field(page).press('Enter');
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/Draft the launch note/,{timeout:3000});
 // A Turn of the Conversation's own session: the fake Engine answers words with no `REPLY` line with its own.
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Draft the launch note/,{timeout:30000});
 expect(([...fake.settings.chat.live.values()] as {stored:string}[]).some(chat=>chat.stored===session)).toBe(true);
});
