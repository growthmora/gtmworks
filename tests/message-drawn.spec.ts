import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #756: a message sent in an open Conversation is on screen within 200 ms of the press, while the Engine is slow to take
// it (its send answered only once the message is drawn). The time is measured in the `alone` project, with no other browser, stack or
// worker beside it (#1945): on a browser shard four lanes share the runner's four CPUs, and the same press was drawn in
// 204-274 ms there seven times (#1438), as the navigation budgets were before #69 measured them alone. What the page
// draws meanwhile (its own `sending` copy, "Thinking…", the message once after the reply) is message-sending.spec.ts's.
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
test.afterAll(async()=>{ if(fake) fake.settings.chat.beforeSubmit=null; await fake?.close(); });

test('a message sent while the Engine is slow to take it is drawn within 200 ms of the press',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const first=`Hello ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(first);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${first}`})).toBeVisible({timeout:30000});

 let answerSend=()=>{};
 fake.settings.chat.beforeSubmit=new Promise<void>(resolve=>{ answerSend=resolve; });
 const text=`Plan the December campaign ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(text);
 // The time from the press to the message in the transcript, measured in the page itself.
 await page.evaluate(said=>{
  const marks=window as unknown as {pressed?:number,drawn?:number};
  document.querySelector('.composer__send')!.addEventListener('click',()=>{ marks.pressed=performance.now(); },{capture:true,once:true});
  const seen=new MutationObserver(()=>{ const bubble=[...document.querySelectorAll('.turn--user .bubble--user')].find(each=>each.textContent===said); if(bubble) { marks.drawn=performance.now(); seen.disconnect(); } });
  seen.observe(document.querySelector('.turns')!,{subtree:true,childList:true,characterData:true});
 },text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.turn--user').filter({hasText:text})).toBeVisible();
 const {pressed:at,drawn}=await page.evaluate(()=>{ const marks=window as unknown as {pressed:number,drawn:number}; return {pressed:marks.pressed,drawn:marks.drawn}; });
 expect(drawn-at,'drawn within 200 ms of the press').toBeLessThan(200);
 answerSend();
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${text}`})).toBeVisible({timeout:30000});
});
