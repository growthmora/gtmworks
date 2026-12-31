import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { opensBeneath } from './opened-step';

// #646: while Lead works on a reply, the line under the transcript names the step it is on now and the turn's steps list
// fills in. The Conversation is Lead's Engine session (#883), and since #1511 its message is a Turn on the Engine's chat
// socket: the fake model plays the message's own lines (tests/fake-hermes-socket.mjs), holding on `DELAY` until the test
// lets it go, on a call that asks the Engine's approval until it is allowed, and on `HOLD` before its reply. A reload
// mid-Turn draws the steps so far at once, and the reply that lands carries the list in their place, once.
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
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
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
 await signIn(page,'omar@example.com',`/c/pq-learning/chat/${lead}`);
 const words=`Plan the Meta campaign ${Date.now()}`;
 // Long enough to fill the reading width of the panel the running Step opens in (#4474).
 const filter='courses.filter(course => course.city === home && course.price < budget).sort((one, other) => one.price - other.price).slice(0, 20)';
 // A path on the Engine's own disk is never shown: it is in the Engine's preview of read_file, not in what the call was given.
 const text=[words,'DELAY 60',`CALL web_search {"query":"accounting courses Cairo","context":"accounting courses Cairo","code":"${filter}"}`,
  'CALL read_file {"path":"campaigns.csv","context":"/opt/data/work/campaigns.csv"}','HOLD'].join('\n');
 await page.getByLabel('Message',{exact:true}).fill(text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
 // The Turn is held working on the Conversation's Engine session (#883) until it is let go.
 type LiveChat={live:string,stored:string,profile:string,running:boolean,pending:Map<string,{settle:(answer:object,how:string)=>void}>};
 const turn=()=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.running);
 await expect.poll(()=>!!turn()&&fake.settings.chat.held.has(turn()!.live),{timeout:20000}).toBe(true);
 const chat=turn()!;
 const line=page.locator('.activity');
 const now=line.locator('.activity__t');
 const live=page.locator('li[data-live]'); const said=live.locator('.steps__said');
 // The Turn has made no call yet: the line in its reply says so, and no other does.
 await expect(said).toHaveText('Thinking',{timeout:20000});
 await expect(live.locator('.sender')).toContainText('Lead');
 await expect(line).toHaveCount(0);
 // The Engine sums up the earlier Conversation first (#5481): the line says so, a reload says it too, and it goes as the Turn goes on.
 fake.settings.chat.compact(chat.live);
 await expect(now).toHaveText('Summing up the earlier conversation first…',{timeout:20000});
 await page.reload();
 await expect(now).toHaveText('Summing up the earlier conversation first…',{timeout:20000});
 await expect(line.locator('.activity__who')).toHaveText('Lead');
 fake.settings.chat.compact(chat.live,false);
 await expect(said).toHaveText('Thinking'); await expect(line).toHaveCount(0);
 fake.settings.chat.compact(chat.live);
 await expect(now).toHaveText('Summing up the earlier conversation first…');
 fake.settings.chat.release(chat.live);
 // While the Turn waits on the call's approval the line says whom it waits for (#4665); the Step names the call made now.
 await expect(now).toHaveText('Waiting for your answer',{timeout:20000});
 await expect(line).not.toContainText(/web_search|\d:\d\d/);
 await expect.poll(()=>chat.pending.size,{timeout:20000}).toBe(1);
 // The Step running now opens beneath its name, as a finished one does (#4474); the card is open with no press (#5811).
 const steps=page.locator('li[data-live] .steps__toggle');
 await expect(steps).toHaveAttribute('aria-expanded','true');
 await expect(steps).toHaveText('Searching the web');
 await expect(page.locator('li[data-live] .step--run')).toContainText('Searching the web');
 await opensBeneath(page,page.locator('li[data-live] .step--run'));
 for(const pending of [...chat.pending.values()]) pending.settle({choice:'once'},'resolved');
 // Both calls ended, the second failed, and the Turn holds before its reply.
 const done=['Searched the web accounting courses Cairo','Read a file campaigns.csv Failed'];
 await expect(live.locator('.steps__list .step .step__open')).toHaveText(done,{timeout:20000});
 await expect(said).toHaveText('Thinking');
 // Opened again mid-Turn: the line and the steps so far, not an empty line.
 await page.reload();
 await expect(said).toHaveText('Thinking',{timeout:20000});
 await expect(steps).toHaveAttribute('aria-expanded','true');
 await expect(live.locator('.steps__list .step').first()).toBeVisible();
 await expect(live.locator('.steps__list .step')).toHaveText(done);
 // The reply lands with the steps drawn once where the live card was, folded to the line that says what they were, which opens to them.
 fake.settings.chat.release(chat.live);
 const reply=page.locator('.turn--agent').filter({hasText:`Reply to: ${words}`});
 await expect(reply).toBeVisible({timeout:30000});
 await expect(live).toHaveCount(0);
 await expect(line).toHaveCount(0);
 await expect(page.locator('.steps')).toHaveCount(1);
 await expect(reply.locator('.steps__toggle')).toHaveText('Searched the web, read a file, 1 failed');
 await expect(reply.locator('.steps__toggle')).toHaveAttribute('aria-expanded','false');
 await reply.locator('.steps__toggle').click();
 await expect(reply.locator('.steps__list .step').first()).toBeVisible();
 await expect(reply.locator('.steps__list .step')).toHaveText(done);
 await expect(reply.locator('.steps__list')).not.toContainText('/opt/data');
 // Read again from the session, the turn's two calls are the reply's list.
 await page.reload();
 await expect(reply.locator('.steps__toggle')).toHaveText('Searched the web, read a file, 1 failed',{timeout:20000});
 if(await reply.locator('.steps__toggle').getAttribute('aria-expanded')!=='true') await reply.locator('.steps__toggle').click();
 await expect(reply.locator('.steps__list .step')).toHaveText(done);
 // One message was one Turn, on the profile of the Agent the Conversation is with, and no Run (#1511).
 expect(fake.settings.chat.prompts).toEqual([text]);
 expect(chat.profile,'on the profile the Conversation\'s Agent is on').toBe(profile);
 expect(fake.settings.counts().runStart??0).toBe(0);
});
