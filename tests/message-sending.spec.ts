import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #756: on a slow Engine, which answers a message's send late, a message sent in an open Conversation is on screen at
// once, drawn by the page itself, with the line under the transcript reading "Thinking"; once the reply lands the message
// is there once. Its 200 ms budget is measured with the machine to itself, in message-drawn.spec.ts (#1945).
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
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
test.afterAll(async()=>{ if(fake) for(const chat of fake.settings.chat.live.values()) fake.settings.chat.release(chat.live); await fake?.close(); });

test('a message sent while the Engine is slow to take it is on screen at once, the line reads Thinking, and it is there once after the reply',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const first=`Hello ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(first);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${first}`})).toBeVisible({timeout:30000});

 // The Engine answers the send only once the test lets it, and its Turn is held at its first model call (`DELAY`), so
 // "Thinking…" is read while the Turn surely works: a Turn the fake plays at once can end before the line is read (#1438).
 let answerSend=()=>{};
 fake.settings.chat.beforeSubmit=new Promise<void>(resolve=>{ answerSend=resolve; });
 const text=`Plan the December campaign ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(`${text}\nDELAY 60`);
 // What the page drew first for the message: its own drawing of it, before the Engine answered the send.
 await page.evaluate(said=>{
  const marks=window as unknown as {kind?:string|null};
  const seen=new MutationObserver(()=>{ const bubble=[...document.querySelectorAll('.turn--user .bubble--user')].find(each=>each.textContent?.includes(said)); if(bubble) { marks.kind=bubble.closest('li')!.getAttribute('data-kind'); seen.disconnect(); } });
  seen.observe(document.querySelector('.turns')!,{subtree:true,childList:true,characterData:true});
 },text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 const mine=page.locator('.turn--user').filter({hasText:text});
 await expect(mine).toBeVisible();
 // Drawn by the page before the Engine answered the send: the message the person sent, not yet the stored one.
 expect(await page.evaluate(()=>(window as unknown as {kind:string|null}).kind)).toBe('sending');
 await expect(page.locator('.activity .activity__t')).toHaveText('Thinking…');
 answerSend();
 const held=()=>[...fake.settings.chat.live.values()].find((chat:{running:boolean,prompt?:string})=>chat.running&&String(chat.prompt??'').includes(text)) as {live:string}|undefined;
 await expect.poll(()=>!!held(),{timeout:20000}).toBe(true);
 await expect(page.locator('.activity .activity__t')).toHaveText('Thinking…');
 fake.settings.chat.release(held()!.live);
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${text}`})).toBeVisible({timeout:30000});
 await expect(mine).toHaveCount(1);
 await expect(mine).not.toHaveAttribute('data-kind','sending');
});

// #2784: a new chat's first message is drawn the moment Send is pressed, with "Thinking…", while the server opens the
// Engine's session and the Engine is slow to take the message; the page moves to the Conversation once the send is
// answered, and the message is there once after the reply.
test('a new chat\'s first message is drawn at once, with Thinking, while the Engine is slow to take it, and once on its Conversation',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 let answerSend=()=>{};
 fake.settings.chat.beforeSubmit=new Promise<void>(resolve=>{ answerSend=resolve; });
 const text=`The first words of a new chat ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 const mine=page.locator('.turn--user').filter({hasText:text});
 await expect(mine).toBeVisible();
 await expect(mine).toHaveAttribute('data-kind','sending');
 await expect(page.locator('.activity .activity__t')).toHaveText('Thinking…');
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('');
 // Still the New chat: the Engine has not taken the message, so the server has not answered.
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/chat/${lead}$`));
 answerSend();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${text}`})).toBeVisible({timeout:30000});
 await expect(mine).toHaveCount(1);
});
