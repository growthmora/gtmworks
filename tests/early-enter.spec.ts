import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { earlyEnterTaken } from '../lib/early-enter';

// #1417: an Enter pressed in the Message box before its code has loaded is the person's, as the words typed before it
// are (lib/early-enter). The page's scripts are held back here, so the box is the server's alone: a plain Enter then
// sends the message once the code is there, without a line end, and words typed after it stay in the box; Shift+Enter
// stays a new line, and an Enter on an empty box sends nothing: in both, the next Enter, the code's, is the only send.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
let conversation='';

test.describe.configure({mode:'serial'});
// The presses here are made before the page is wired, on purpose: they do not wait for it (tests/wired.ts).
test.use({actBeforeWired:true});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// Opens `path` with the page's scripts held back until `release` is called: the box is the one the server drew.
async function heldBack(page:Page,path:string) {
 let release=()=>{};
 const held=new Promise<void>(resolve=>{ release=resolve; });
 await page.route(/\/_next\/static\/.*\.js(\?|$)/,async route=>{ await held; await route.continue(); });
 await page.goto(path,{waitUntil:'domcontentloaded'});
 const box=page.getByLabel('Message',{exact:true});
 await expect(box).toBeVisible();
 expect(await box.getAttribute(earlyEnterTaken),'the box is not yet taken by its code').toBeNull();
 return {box,release:async()=>{ release(); await expect(box).toHaveAttribute(earlyEnterTaken,'',{timeout:30000}); }};
}
// What each message's Turn read on the Engine's chat socket, in order (#1511): a private Conversation's message is a Turn.
const sent=()=>fake.settings.chat.prompts;
const turnsOf=(input:string)=>sent().filter(prompt=>prompt===input).length;
// Nothing was sent as the code took the box: an Enter now sends what the box holds, and that is the one new Turn.
// The reply is read as drawn: a line end in it is a line break (#1474), not a character of its text.
const onlySend=async(page:Page,before:number,text:string)=>{
 await page.getByLabel('Message',{exact:true}).press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText(`Reply to: ${text}`,{timeout:30000,useInnerText:true});
 expect(sent().slice(before),'the one send is the code\'s').toEqual([text]);
};

test('an Enter pressed before the code has loaded sends the message once it is there, with no line end, and the box is empty',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning');
 const {box,release}=await heldBack(page,`/c/rs-learning/chat/${lead}`);
 await box.click(); await page.keyboard.type('Plan the launch'); await page.keyboard.press('Enter');
 await expect(box,'the Enter added no line').toHaveValue('Plan the launch');
 await release();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 conversation=page.url().split('/').at(-1)!;
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Plan the launch',{timeout:30000});
 expect(turnsOf('Plan the launch'),'sent once, as typed').toBe(1);
 expect(sent().some(prompt=>prompt.startsWith('Plan the launch\n')),'with no line end').toBe(false);
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('');
});

test('in a new chat, words typed after an early Enter are in the box of the Conversation it opens',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning');
 const {box,release}=await heldBack(page,`/c/rs-learning/chat/${lead}`);
 await box.click(); await page.keyboard.type('Draft the plan'); await page.keyboard.press('Enter'); await page.keyboard.type('And the budget');
 await release();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Draft the plan',{timeout:30000});
 expect(turnsOf('Draft the plan')).toBe(1);
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('And the budget');
});

test('words typed after an early Enter stay in the box as the next message\'s start',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning');
 const {box,release}=await heldBack(page,`/c/rs-learning/conversations/${conversation}`);
 await box.click(); await page.keyboard.type('Write the post'); await page.keyboard.press('Enter'); await page.keyboard.type('Then the email');
 await release();
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Write the post',{timeout:30000});
 expect(turnsOf('Write the post')).toBe(1);
 await expect(box).toHaveValue('Then the email');
 // A press now is the code's, as before.
 await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Then the email',{timeout:30000});
 expect(turnsOf('Then the email')).toBe(1);
 await expect(box).toHaveValue('');
});

test('an early message whose answer was lost goes back alone with its send key: Try again makes no second Turn, and the words after it come back once it is sent',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning');
 // The Engine starts the Turn, but the browser never hears so: the answer is replaced with a refusal, once.
 let lost=false;
 await page.route(/\/api\/conversations/,async route=>{
  if(lost||route.request().method()!=='POST') return route.fallback();
  lost=true; await route.fetch();
  await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({error:'conversationHermesFailed'})});
 });
 const {box,release}=await heldBack(page,`/c/rs-learning/conversations/${conversation}`);
 await box.click(); await page.keyboard.type('Book the venue'); await page.keyboard.press('Enter'); await page.keyboard.type('And the caterer');
 await release();
 const line=page.locator('.composer-error');
 await expect(line.getByRole('button',{name:'Try again'})).toBeVisible({timeout:30000});
 await expect(box,'the message alone, as it was sent').toHaveValue('Book the venue');
 await line.getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Book the venue',{timeout:30000});
 expect(turnsOf('Book the venue'),'the same send key answers with the Turn the Engine started').toBe(1);
 expect(sent().some(prompt=>prompt.includes('And the caterer')),'the words after it were not sent').toBe(false);
 await expect(box).toHaveValue('And the caterer');
});

test('Shift+Enter before the code has loaded is a new line, and nothing is sent',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning');
 const {box,release}=await heldBack(page,`/c/rs-learning/conversations/${conversation}`);
 const before=sent().length;
 await box.click(); await page.keyboard.type('First line'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('second');
 await release();
 await expect(box).toHaveValue('First line\nsecond');
 await onlySend(page,before,'First line\nsecond');
});

test('an Enter on an empty box before the code has loaded sends nothing afterwards',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning');
 const {box,release}=await heldBack(page,`/c/rs-learning/conversations/${conversation}`);
 const before=sent().length;
 await box.click(); await page.keyboard.press('Enter');
 await release();
 await expect(box).toHaveValue('');
 await box.fill('After the empty Enter');
 await onlySend(page,before,'After the empty Enter');
});
