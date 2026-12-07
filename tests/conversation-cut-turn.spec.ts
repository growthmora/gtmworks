import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1408: a turn the Engine's restart cut off ends in the session with the steps it made and neither a reply nor the row
// that closes a stopped turn. The Conversation draws it as a stopped turn is drawn, read from the Engine's session on
// every read: its steps, the Routine line for the Routine it made and the "cut off" note, with Try again under them, so
// its person sees what was done before asking again. The Run still working is drawn as working, never as cut off.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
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
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });
test.afterEach(()=>{ Object.assign(fake.settings,{messagesFail:()=>false,liveSteps:()=>[],livePace:10,reply:(input:string)=>`Reply to: ${input}`}); });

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
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Ads','${session}')`);
 fake.settings.sessions.set(session,{profile,messages});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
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
 await expect(turn.locator('.steps__toggle')).toHaveText(/^Used 2 tools/);
 await expect(turn.locator('[data-outcome=cut]')).toContainText('Cut off. Ads was cut off before replying');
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
 await expect(turn.locator('.step').first()).toContainText('gtmworks_make_agent');
 // It is the Engine's session, drawn again on a reload.
 await page.reload();
 await drawnCut(page);
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:test.info().outputPath('cut-turn.png')});
 // Try again is under the steps: one Run on the same words, its reply under the cut turn, which keeps its note.
 const starts=fake.settings.counts().runStart??0;
 await cutOf(page).getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Make me an Agent/,{timeout:30000});
 expect(fake.settings.counts().runStart??0,'one Run started for the press').toBe(starts+1);
 expect(fake.settings.runs.at(-1)?.input).toBe('Make me an Agent that sorts the new leads every Thursday at 2');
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
 await expect(page.locator('.turns > li.msg')).toHaveText([/Make me the lead sorter/,/Cut off\. Ads was cut off before replying/,/Is it working\?/,/Yes, Lead Sorter runs every Thursday\./]);
 await expect(cutOf(page).getByRole('button',{name:'Try again'})).toHaveCount(0);
});

test('the same turn while its Run still works is drawn as working, never as cut off',async({page})=>{
 test.setTimeout(150000);
 await opened(page,[]);
 fake.settings.livePace=2500;
 const t0=Date.now(); const log:string[]=[]; let last='';
 const iv=setInterval(()=>{ const now=`runs=${fake.settings.runs.map((r:any)=>`${r.id.slice(-6)}:${r.turnStarted?'S':''}${r.liveEnded?'E':''}`).join(',')} msgs=${[...fake.settings.sessions.values()].map((x:any)=>x.messages.map((m:any)=>m.role[0]+(m.content?'+':'')).join('')).join('/')}`; if(now!==last) log.push(`${Date.now()-t0} ${now}`); last=now; },50);
 page.on('console',m=>{ if(m.text().startsWith('DIAG')) log.push(`${Date.now()-t0} ${m.text()}`); });
 page.on('request',r=>{ if(r.url().includes('/api/conversation')) log.push(`${Date.now()-t0} REQ ${r.method()} ${r.url().replace(/^.*\/api\//,'').slice(0,60)}`); });
 page.on('requestfinished',r=>{ if(r.url().includes('/api/conversation')) log.push(`${Date.now()-t0} END ${r.url().replace(/^.*\/api\//,'').slice(0,60)}`); });
 await page.addInitScript(()=>{ let prev=''; new MutationObserver(()=>{ const sum=[...document.querySelectorAll('.turns > li')].map(l=>(l.getAttribute('data-kind')??'')+'/'+(l.hasAttribute('data-live')?'L':'')+'/'+(l.getAttribute('data-author')??'')+[...l.querySelectorAll('[data-outcome]')].map(o=>'!'+o.getAttribute('data-outcome')).join('')+':'+(l.textContent??'').slice(0,30)).join(' | ')+[...document.querySelectorAll('.transcript [data-outcome]')].filter(o=>!o.closest('.turns')).map(o=>' ##'+o.getAttribute('data-outcome')).join(''); if(sum!==prev){ prev=sum; console.log('DIAG '+Math.round(performance.now())+' '+sum); } }).observe(document,{subtree:true,childList:true,characterData:true}); });
 fake.settings.liveSteps=()=>[{tool:'web_search',preview:'leads'},{tool:'read_file',preview:'leads.csv'},{tool:'terminal',preview:'sort'}];
 await send(page,'Sort the leads');
 await expect(page.locator('li[data-live] .steps__toggle')).toBeVisible({timeout:20000});
 // The session now holds the person's message and a step with no reply: read again while the Run works, it is the live
 // turn, as it is in the tab that sent it.
 await page.reload();
 await expect(page.locator('li[data-live]')).toBeVisible({timeout:20000});
 // A message queued behind it (#877) leaves it the Run working now.
 await send(page,'And the old ones');
 const reply=page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Sort the leads'});
 // Every look until the reply lands counts a cut note or a "No reply" drawn meanwhile.
 let drawnAsCut=0;
 await expect.poll(async()=>{ drawnAsCut+=await page.locator('[data-outcome=cut],[data-outcome=no-reply]').count(); return reply.count(); },{timeout:60000,intervals:[200]}).toBe(1);
 clearInterval(iv); console.log(`DRAWN ${drawnAsCut}\n`+log.join('\n'));
 expect(drawnAsCut,'no cut note while the Run works').toBe(0);
 await expect(reply.locator('.steps__toggle')).toHaveText(/^Used 3 tools/);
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
 fake.settings.messagesFail=offset=>offset===0;
 await page.locator('.transcript').evaluate(view=>{ view.scrollTop=0; view.dispatchEvent(new Event('scroll')); });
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
 await expect(turn.locator('.steps__toggle')).toHaveText(/^Used 60 tools/,{timeout:20000});
 await expect(page.locator('.turns .note[data-kind="routine"]')).toHaveCount(60);
 await turn.getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Make sixty weekly reports/,{timeout:30000});
 expect(fake.settings.runs.at(-1)?.input).toBe('Make sixty weekly reports');
});

test('a cut turn longer than two pages in the middle of a Conversation is drawn where it ended, once',async({page})=>{
 test.setTimeout(150000);
 const later=Array.from({length:40},(_,n)=>[{role:'user',content:`Question ${n}`,timestamp:sentAt+1000+n*2,display_kind:'internal_notification'},
  {role:'assistant',content:`Answer ${n}\n\nwith a second paragraph to take some room.`,finish_reason:'stop',timestamp:sentAt+1001+n*2}]).flat();
 await opened(page,[...longCut('Make sixty weekly reports',sentAt),...later]);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Answer 39/,{timeout:20000});
 // Scrolled up until the cut turn is read.
 await expect.poll(async()=>{ await page.locator('.transcript').evaluate(view=>{ view.scrollTop=0; view.dispatchEvent(new Event('scroll')); }); return cutOf(page).count(); },{timeout:30000,intervals:[500]}).toBe(1);
 await expect(cutOf(page).locator('.steps__toggle')).toHaveText(/^Used 60 tools/);
 await expect(cutOf(page).getByRole('button',{name:'Try again'})).toHaveCount(0);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Make sixty weekly reports'})).toHaveCount(1);
});
