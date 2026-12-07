import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #756: on a slow Engine, whose start of a Run is answered 3 seconds late, a message sent in an open Conversation is on
// screen at once, drawn by the page itself, with the line under the transcript reading "Thinking"; once the reply lands the
// message is there once. Its 200 ms budget is measured with the machine to itself, in message-drawn.spec.ts (#1945).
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
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead','General',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ if(fake) Object.assign(fake.settings,{startDelay:0,liveHold:false}); await fake?.close(); });

test('a message sent while the Engine is slow to start its Run is on screen at once, the line reads Thinking, and it is there once after the reply',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const first=`Hello ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(first);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${first}`})).toBeVisible({timeout:30000});

 fake.settings.startDelay=3000;
 // The Run is held once it starts until "Thinking…" was read: the fake Engine plays its reply at once, and a Run that
 // ended before the start was answered left no working line to read (#1438).
 fake.settings.liveHold=true;
 const text=`Plan the December campaign ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(text);
 // What the page drew first for the message: its own drawing of it, before the Engine answered the start.
 await page.evaluate(said=>{
  const marks=window as unknown as {kind?:string|null};
  const seen=new MutationObserver(()=>{ const bubble=[...document.querySelectorAll('.turn--user .bubble--user')].find(each=>each.textContent===said); if(bubble) { marks.kind=bubble.closest('li')!.getAttribute('data-kind'); seen.disconnect(); } });
  seen.observe(document.querySelector('.turns')!,{subtree:true,childList:true,characterData:true});
 },text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 const mine=page.locator('.turn--user').filter({hasText:text});
 await expect(mine).toBeVisible();
 // Drawn by the page before the Engine answered the start: the message the person sent, not yet the stored one.
 expect(await page.evaluate(()=>(window as unknown as {kind:string|null}).kind)).toBe('sending');
 await expect(page.locator('.activity .activity__t')).toHaveText('Thinking…');
 fake.settings.liveHold=false;
 await expect.poll(()=>fake.settings.runs.find(run=>run.input===text)?.id,{timeout:20000}).toBeTruthy();
 fake.settings.release(fake.settings.runs.find(run=>run.input===text)!.id);
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${text}`})).toBeVisible({timeout:30000});
 await expect(mine).toHaveCount(1);
 await expect(mine).not.toHaveAttribute('data-kind','sending');
});
