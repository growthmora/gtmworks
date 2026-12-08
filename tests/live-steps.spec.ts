import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #646: while Lead works on a reply, the line under the transcript names the step it is on now and the turn's steps list
// fills in. The Conversation is Lead's Engine session (#883), and since #1511 its message is a Turn on the Engine's chat
// socket: the fake model plays the message's own lines (tests/fake-hermes-socket.mjs), holding on `DELAY` until the test
// lets it go, on a call that asks the Engine's approval until it is allowed, and on `HOLD` before its reply. A reload
// mid-Turn draws the steps so far at once, and the reply that lands carries the list in their place, once.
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
test.afterAll(async()=>{ if(fake) { for(const live of [...fake.settings.chat.held.keys()]) fake.settings.chat.release(live); await fake.close(); } });

test('while Lead works, its step now and its steps so far are on screen live, a reload keeps them, and the reply takes their place',async({page})=>{
 test.setTimeout(120000);
 // web_search asks the Engine's approval first, so the Turn waits on it as a step made now; read_file fails.
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
 fake.settings.chat.tools.set('read_file',{run:()=>({success:false,error:'not found'})});
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const words=`Plan the Meta campaign ${Date.now()}`;
 // A path is never shown: read_file's preview is the work folder's path.
 const text=[words,'DELAY 60','CALL web_search {"query":"accounting courses Cairo","context":"accounting courses Cairo"}',
  'CALL read_file {"path":"campaigns.csv","context":"/opt/data/work/campaigns.csv"}','HOLD'].join('\n');
 await page.getByLabel('Message',{exact:true}).fill(text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 // The Turn is held working on the Conversation's Engine session (#883) until it is let go.
 type LiveChat={live:string,stored:string,profile:string,running:boolean,pending:Map<string,{settle:(answer:object,how:string)=>void}>};
 const turn=()=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.running);
 await expect.poll(()=>!!turn()&&fake.settings.chat.held.has(turn()!.live),{timeout:20000}).toBe(true);
 const chat=turn()!;
 const line=page.locator('.activity');
 const now=line.locator('.activity__t');
 // The Turn has made no call yet.
 await expect(now).toHaveText('Thinking…',{timeout:20000});
 await expect(line.locator('.activity__who')).toHaveText('Lead');
 fake.settings.chat.release(chat.live);
 // The call made now, while the Turn waits on its approval.
 await expect(now).toContainText('web_search',{timeout:20000});
 await expect.poll(()=>chat.pending.size,{timeout:20000}).toBe(1);
 for(const pending of [...chat.pending.values()]) pending.settle({choice:'once'},'resolved');
 // Both calls ended, the second failed, and the Turn holds before its reply.
 const live=page.locator('li[data-live]');
 await expect(live.locator('.steps__toggle')).toHaveText('Used 2 tools',{timeout:20000});
 await expect(now).toHaveText('Writing the reply…');
 // Opened again mid-Turn: the steps so far and the line, not an empty line, the failed call with its error under it.
 await page.reload();
 await expect(now).toHaveText('Writing the reply…',{timeout:20000});
 await live.locator('.steps__toggle').click();
 await expect(live.locator('.steps__list .step')).toHaveText(['web_search · accounting courses CairoDone','read_fileFailednot found']);
 // The reply lands with the steps drawn once where the live list was, still open.
 fake.settings.chat.release(chat.live);
 const reply=page.locator('.turn--agent').filter({hasText:`Reply to: ${words}`});
 await expect(reply).toBeVisible({timeout:30000});
 await expect(live).toHaveCount(0);
 await expect(line).toHaveCount(0);
 await expect(page.locator('.steps')).toHaveCount(1);
 await expect(reply.locator('.steps__toggle')).toHaveText(/^Used 2 tools\b/);
 await expect(reply.locator('.steps__toggle')).toHaveAttribute('aria-expanded','true');
 await expect(reply.locator('.steps__list .step')).toHaveText(['web_search · accounting courses CairoDone','read_file · campaigns.csvFailednot found']);
 await expect(reply.locator('.steps__list')).not.toContainText('/opt/data');
 // Read again from the session, the turn's two calls are the reply's list.
 await page.reload();
 await expect(reply.locator('.steps__toggle')).toHaveText(/^Used 2 tools\b/,{timeout:20000});
 if(await reply.locator('.steps__toggle').getAttribute('aria-expanded')!=='true') await reply.locator('.steps__toggle').click();
 await expect(reply.locator('.steps__list .step')).toHaveText(['web_search · accounting courses CairoDone','read_file · campaigns.csvFailednot found']);
 // One message was one Turn, on the profile of the Agent the Conversation is with, and no Run (#1511).
 expect(fake.settings.chat.prompts).toEqual([text]);
 expect(chat.profile,'on the profile the Conversation\'s Agent is on').toBe(profile);
 expect(fake.settings.counts().runStart??0).toBe(0);
});
