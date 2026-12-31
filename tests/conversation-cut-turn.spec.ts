import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1408: a turn the Engine's restart cut off ends in the session with the steps it made and neither a reply nor the row
// that closes a stopped turn. The Conversation draws it as a stopped turn is drawn, read from the Engine's session on
// every read: its steps, the Routine line for the Routine it made and the "cut off" note, with Try again under them, so
// its person sees what was done before asking again. The Turn still working is drawn as working, never as cut off
// (#1511: every private Conversation's message is a Turn on the Engine's socket).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });
test.afterEach(()=>{
 fake.settings.messagesFail=()=>false;
 for(const chat of [...fake.settings.chat.live.values()] as {live:string}[]) fake.settings.chat.release(chat.live);
});

// The turn the restart cut, as the Engine's session held it (#1408, "Lead Sorter"): the person's message, the Agent made,
// the Routine set up, each with its result, and nothing after.
const sentAt=Date.parse('2026-12-04T08:05:00Z')/1000;
const cutTurn=(words:string,at:number)=>{
 const agent={id:`call_a${at}`,type:'function',function:{name:'gtmworks_make_agent',arguments:JSON.stringify({name:'Lead Sorter',speciality:'Sorts the new leads'})}};
 const routine={id:`call_r${at}`,type:'function',function:{name:'cronjob_manage',arguments:JSON.stringify({action:'create',name:'Lead Sorter',schedule:'0 14 * * 4',prompt:'Sort the new leads'})}};
 return [
  {role:'user',content:words,timestamp:at,display_kind:'internal_notification',display_metadata:{submission_id:`run_${randomUUID().slice(0,8)}`}},
  {role:'assistant',content:'',tool_calls:[agent],finish_reason:'tool_calls',timestamp:at+2},
  {role:'tool',tool_call_id:agent.id,tool_name:'gtmworks_make_agent',content:JSON.stringify({success:true,profile:'ag-491725df',name:'Lead Sorter'}),timestamp:at+4},
  {role:'assistant',content:'',tool_calls:[routine],finish_reason:'tool_calls',timestamp:at+5},
  {role:'tool',tool_call_id:routine.id,tool_name:'cronjob_manage',content:JSON.stringify({success:true,job_id:'ca1fbe171886',name:'Lead Sorter',schedule:'0 14 * * 4'}),timestamp:at+7},
 ];
};
// A Conversation of Omar's on a session that holds `messages`, opened.
const opened=async(page:Page,messages:object[])=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Ads','${session}')`);
 fake.settings.sessions.set(session,{profile,messages});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 return conversation;
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const cutOf=(page:Page)=>page.locator('.msg[data-author=agent]').filter({has:page.locator('[data-outcome=cut]')});
// The cut turn as it is drawn: its name, its two steps, the Routine it made, and the one note, with no "No reply".
const drawnCut=async(page:Page)=>{
 const turn=cutOf(page);
 await expect(turn).toHaveCount(1,{timeout:20000});
 await expect(turn.locator('.sender')).toContainText('Ads');
 await expect(turn.locator('.steps__toggle')).toHaveText('Made an Agent, worked on a Routine');
 await expect(turn.locator('[data-outcome=cut]')).toContainText('Ads was cut off before replying');
 await expect(page.locator('.turns .note[data-kind="routine"]')).toContainText('Routine created: Lead Sorter');
 await expect(page.locator('[data-outcome=no-reply]')).toHaveCount(0);
 return turn;
};

test('a turn the Engine\'s restart cut keeps its steps and the Routine it made, says it was cut off, and Try again asks once more',async({page})=>{
 test.setTimeout(150000);
 await opened(page,cutTurn('Make me an Agent that sorts the new leads every Thursday at 2',sentAt));
 const turn=await drawnCut(page);
 await turn.locator('.steps__toggle').click();
 await expect(turn.locator('.step')).toHaveCount(2);
 await expect(turn.locator('.step').first()).toContainText('Made an Agent'); await expect(turn).not.toContainText('gtmworks_');
 // It is the Engine's session, drawn again on a reload.
 await page.reload();
 await drawnCut(page);
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:test.info().outputPath('cut-turn.png')});
 // Try again is under the steps: one Turn on the same words, its reply under the cut turn, which keeps its note.
 const sent=fake.settings.chat.prompts.length;
 await cutOf(page).getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Make me an Agent/,{timeout:30000});
 expect(fake.settings.chat.prompts.slice(sent),'one Turn started for the press').toEqual(['Make me an Agent that sorts the new leads every Thursday at 2']);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Make me an Agent'})).toHaveCount(1);
 await expect(cutOf(page)).toHaveCount(1);
 await expect(cutOf(page).getByRole('button',{name:'Try again'})).toHaveCount(0);
});

test('a cut turn in the middle of a Conversation is drawn in its own place, with no Try again',async({page})=>{
 test.setTimeout(120000);
 // A row the Engine hides closes the cut turn in the session: the turn is still drawn where its steps are.
 await opened(page,[...cutTurn('Make me the lead sorter',sentAt),
  {role:'user',content:'[System note]',display_kind:'hidden',timestamp:sentAt+30},
  {role:'user',content:'Is it working?',timestamp:sentAt+60,display_kind:'internal_notification'},
  {role:'assistant',content:'Yes, Lead Sorter runs every Thursday.',finish_reason:'stop',timestamp:sentAt+62}]);
 await drawnCut(page);
 await expect(page.locator('.turns > li.msg')).toHaveText([/Make me the lead sorter/,/Ads was cut off before replying/,/Is it working\?/,/Yes, Lead Sorter runs every Thursday\./]);
 await expect(cutOf(page).getByRole('button',{name:'Try again'})).toHaveCount(0);
});

test('the same turn while its Turn still works is drawn as working, never as cut off',async({page})=>{
 test.setTimeout(150000);
 await opened(page,[]);
 // Its three steps are made, then the fake Engine holds the Turn (`HOLD`) with no reply until it is let go.
 await send(page,['Sort the leads','CALL web_search {"query":"leads"}','CALL read_file {"path":"leads.csv"}','CALL terminal {"command":"sort"}','HOLD'].join('\n'));
 await page.locator('li[data-live] .steps__toggle:enabled').click({timeout:20000});
 await expect(page.locator('li[data-live] .step')).toHaveCount(3,{timeout:20000});
 // The session now holds the person's message and the steps with no reply: read again while the Turn works, it is the
 // live turn, as it is in the tab that sent it.
 await page.reload();
 await expect(page.locator('li[data-live]')).toBeVisible({timeout:20000});
 // A message queued behind it (#1500) leaves it the Turn working now.
 await send(page,'And the old ones');
 const held=()=>([...fake.settings.chat.live.values()] as {live:string,prompt?:string,running:boolean}[]).find(chat=>chat.running&&String(chat.prompt??'').startsWith('Sort the leads'));
 await expect.poll(()=>!!held()).toBe(true);
 const reply=page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Sort the leads'});
 // Every look until the reply lands counts a cut note or a "No reply" drawn meanwhile; the Turn is let go after the first.
 let drawnAsCut=0; let looks=0;
 await expect.poll(async()=>{
  drawnAsCut+=await page.locator('[data-outcome=cut],[data-outcome=no-reply]').count();
  if(++looks===2) fake.settings.chat.release(held()!.live);
  return reply.count();
 },{timeout:60000,intervals:[200]}).toBe(1);
 expect(drawnAsCut,'no cut note while the Turn works').toBe(0);
 await expect(reply.locator('.steps__toggle')).toHaveText('Searched the web, read a file, ran a command');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: And the old ones/,{timeout:60000});
 await expect(page.locator('[data-outcome]')).toHaveCount(0);
});

// The older page ends inside a turn whose reply is on the newer page, the last row it holds one the Engine hides: when that
// newer page cannot be read as the older one's context, the turn's end is not known there and it is not drawn as cut
// (the server's rule; the page also draws one Agent turn once, from the newer page).
test('a turn whose end is on a newer page that could not be read is not drawn as cut off',async({page})=>{
 test.setTimeout(120000);
 const call=(n:number)=>[{role:'assistant',content:'',tool_calls:[{id:`call_${n}`,type:'function',function:{name:'web_search',arguments:JSON.stringify({query:`q${n}`})}}],finish_reason:'tool_calls',timestamp:sentAt+n*2},
  {role:'tool',tool_call_id:`call_${n}`,tool_name:'web_search',content:'{"results":[]}',timestamp:sentAt+n*2+1}];
 // 22 older messages (the person's, ten steps, a hidden row), then a page of 50 (20 steps, a hidden row, the reply, and
 // four turns after it whose long replies keep the page scrolling once they fold, #1474).
 const older=[{role:'user',content:'Plan the long quarter',timestamp:sentAt,display_kind:'internal_notification'},...Array.from({length:10},(_,n)=>call(n+1)).flat(),{role:'user',content:'[System note]',display_kind:'hidden',timestamp:sentAt+30}];
 const long=(first:string)=>[first,...Array.from({length:20},(_,n)=>`Week ${n+1}: one more line of the plan.`)].join('\n\n');
 const after=Array.from({length:4},(_,n)=>[{role:'user',content:`And month ${n+1}?`,timestamp:sentAt+102+n*2},{role:'assistant',content:long(`Month ${n+1}.`),finish_reason:'stop',timestamp:sentAt+103+n*2}]).flat();
 const newer=[...Array.from({length:20},(_,n)=>call(n+20)).flat(),{role:'user',content:'[System note]',display_kind:'hidden',timestamp:sentAt+100},{role:'assistant',content:long('Here is the quarter.'),finish_reason:'stop',timestamp:sentAt+101},...after];
 await opened(page,[...older,...newer]);
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Month 4.',{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Here is the quarter.'})).toHaveCount(1);
 // The newest page scrolls, so the older one is read only when the reader scrolls up: by then the newest page cannot be
 // read again as its context.
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Plan the long quarter'}),'the older page is not read yet').toHaveCount(0);
 // The newest page came in the page's HTML (#3028): the transcript's own read of it lands before the newer page fails.
 await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)')).toHaveAttribute('aria-busy','false',{timeout:20000});
 fake.settings.messagesFail=offset=>offset===0;
 await page.locator('.transcript:not(.sk-hold):not(.transcript--first)').evaluate(view=>{ view.scrollTop=0; view.dispatchEvent(new Event('scroll')); });
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Plan the long quarter'})).toHaveCount(1,{timeout:20000});
 await expect(page.locator('[data-outcome=cut],[data-outcome=no-reply]')).toHaveCount(0);
});

// A cut turn longer than two pages (60 Routines made, 121 rows): the page reads back to its start, so it is the person's
// and keeps every step; Try again is under it at once, the person's message read however many Routine lines it drew.
const longCut=(words:string,at:number)=>[{role:'user',content:words,timestamp:at,display_kind:'internal_notification',display_metadata:{submission_id:`run_${randomUUID().slice(0,8)}`}},
 ...Array.from({length:60},(_,n)=>{ const id=`call_l${at}_${n}`;
  return [{role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name:'cronjob_manage',arguments:JSON.stringify({action:'create',name:`Report ${n+1}`,schedule:'0 9 * * 1',prompt:'Send it'})}}],finish_reason:'tool_calls',timestamp:at+n+1},
   {role:'tool',tool_call_id:id,tool_name:'cronjob_manage',content:JSON.stringify({success:true,job_id:`job${at}${n}`,name:`Report ${n+1}`,schedule:'0 9 * * 1'}),timestamp:at+n+1}]; }).flat()];
test('a cut turn longer than two pages keeps all its steps and its Try again',async({page})=>{
 test.setTimeout(150000);
 await opened(page,longCut('Make sixty weekly reports',sentAt));
 const turn=cutOf(page);
 await expect(turn.locator('.steps__toggle')).toHaveText('Worked on a Routine',{timeout:20000});
 await turn.locator('.steps__toggle').click(); await expect(turn.locator('.step')).toHaveCount(60);
 await expect(page.locator('.turns .note[data-kind="routine"]')).toHaveCount(60);
 await turn.getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Make sixty weekly reports/,{timeout:30000});
 expect(fake.settings.chat.prompts.at(-1)).toBe('Make sixty weekly reports');
});

test('a cut turn longer than two pages in the middle of a Conversation is drawn where it ended, once',async({page})=>{
 test.setTimeout(150000);
 const later=Array.from({length:40},(_,n)=>[{role:'user',content:`Question ${n}`,timestamp:sentAt+1000+n*2,display_kind:'internal_notification'},
  {role:'assistant',content:`Answer ${n}\n\nwith a second paragraph to take some room.`,finish_reason:'stop',timestamp:sentAt+1001+n*2}]).flat();
 await opened(page,[...longCut('Make sixty weekly reports',sentAt),...later]);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Answer 39/,{timeout:20000});
 // Scrolled up until the turn's start is read: each scroll reads one older page, so the person's message, the oldest row
 // of the turn, is the page that ends the climb (the cut turn can be drawn from the page before it, a page short).
 const asked=page.locator('.msg[data-author=person]').filter({hasText:'Make sixty weekly reports'});
 await expect.poll(async()=>{ await page.locator('.transcript:not(.sk-hold):not(.transcript--first)').evaluate(view=>{ view.scrollTop=0; view.dispatchEvent(new Event('scroll')); }); return asked.count(); },{timeout:30000,intervals:[500]}).toBe(1);
 await expect(cutOf(page)).toHaveCount(1);
 await expect(cutOf(page).locator('.steps__toggle')).toHaveText('Worked on a Routine');
 await expect(cutOf(page).getByRole('button',{name:'Try again'})).toHaveCount(0);
 await expect(asked).toHaveCount(1);
});
