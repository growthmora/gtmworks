import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5069 (ADR 0097): a goal and a loop set in a Team chat, on the shelf above its box, by three Members and a Viewer each on their
// own screen. The fake Engine plays both on the Bot Chat as docs/engine-probes/team-chat-viewer.md question 7 recorded them, and
// begins their Turns by itself. Each part's rules are tests/components/team-chat-shelf.test.tsx (the shelf), tests/team-chat-shelf.test.mjs
// (Roles, the route, the lines) and tests/conversation-turns-team-shelf.test.mjs (the way to the Engine).
const company='10000000-0000-0000-0000-000000000001'; const profile=`co-${company.replaceAll('-','')}`; const agent=randomUUID();
const people={omar:'20000000-0000-0000-0000-000000000001',nour:'20000000-0000-0000-0000-000000000002'};
const at=`/c/rs-learning/team/${agent}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await mkdir('test-results/screenshots',{recursive:true});
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.people set name=case id when '${people.omar}' then 'Omar' else 'Nour' end,language='en' where id in ('${people.omar}','${people.nour}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.beforeEach(()=>{ Object.assign(fake.settings,{reply:()=>'Done with that part.',liveHold:false,livePace:5,goalPause:100,noTeamControl:false,chatRefused:false,liveSteps:()=>[]}); });
test.afterEach(()=>{ const id=fake.settings.botChats.get(profile)?.id; if(id) team().clear(id); fake.settings.liveHold=false; release(); });

const team=()=>(fake.settings.chat as unknown as {team:{clear:(id:string)=>void,run:(id:string)=>boolean,goOn:(id:string)=>boolean,set:(id:string,given:object)=>void,control:(id:string)=>{goal:{status:string}|null,loop:{status:string}|null}}}).team;
const session=()=>fake.settings.botChats.get(profile)!.id;
const turns=()=>fake.settings.engineTurns as {id:string,release?:()=>void,liveEnded?:boolean}[];
const release=()=>{ for(const run of [...fake.settings.runs,...turns()]) fake.settings.release(run.id); };
const runs=()=>fake.settings.runs as {id:string,release?:()=>void}[];
/** The Member's message sent after `before` others, once its Turn is held; and the newest Turn the Engine began by itself, held. */
const asked=async(before:number)=>{ await expect.poll(()=>runs().length>before&&!!runs().at(-1)!.release,{timeout:20000}).toBe(true); return runs().at(-1)!.id; };
const begun=async(after:number)=>{ await expect.poll(()=>turns().length>after&&!!turns().at(-1)!.release,{timeout:20000}).toBe(true); return turns().at(-1)!.id; };
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const type=async(page:Page,text:string)=>{ await box(page).fill(text); await box(page).press('Escape'); await expect(page.getByRole('listbox')).toHaveCount(0); await box(page).press('Enter'); };
const row=(page:Page,kind:'goal'|'loop')=>page.locator(`[data-shelf] [data-shelf-${kind}]`);
const state=(page:Page,kind:'goal'|'loop')=>row(page,kind).locator(`[data-${kind}-state]`);
const open=async(page:Page,kind:'goal'|'loop')=>{ const head=row(page,kind).locator('.srow__open'); if(await head.getAttribute('aria-expanded')==='false') await head.click(); };
const act=async(page:Page,kind:'goal'|'loop',name:string)=>{ await open(page,kind); await row(page,kind).getByRole('button',{name,exact:true}).click(); };
const post=(page:Page,what:string)=>page.request.post('/api/team-chat-shelf',{data:{company,agent,act:what}});
const lines=(page:Page,kind:'goalTurn'|'loopTurn')=>page.locator(`.turns [data-kind=${kind}]`);
// Words only the Engine's own messages hold (tests/fake-hermes-socket/team-shelf.mjs, the pinned Engine's).
const instructions=/standing goal|next concrete step|wakeup|Recurring task|Completion contract|never infer permission|LOOP_COMPLETE|Stop condition|automatic/i;
/** Everything the page's live read is sent, kept beside it. */
const keepLive=(page:Page)=>page.addInitScript(()=>{
 const real=window.fetch; const kept=window as unknown as {live:string}; kept.live='';
 window.fetch=async(...asked)=>{ const answer=await real(...asked); if(!String(asked[0]).startsWith('/api/team-chat-live')||!answer.body) return answer;
  const [mine,theirs]=answer.body.tee(); void (async()=>{ const read=mine.pipeThrough(new TextDecoderStream()).getReader(); for(;;) { const next=await read.read().catch(()=>({done:true as const,value:''})); if(next.done) return; kept.live+=next.value; } })();
  return new Response(theirs,{status:answer.status,headers:answer.headers}); };
});

test('a goal one Member sets shows to another with no reload; either pauses, clears and stops what the other set, a Role that may not start a loop cannot resume it, and a Viewer has no button',async({page,browser})=>{
 test.setTimeout(180000);
 const [nour,lina,viewer]=await Promise.all([browser.newPage(),browser.newPage(),browser.newPage()]);
 await Promise.all([signIn(page,'omar@example.com',at),signIn(nour,'manager@example.com',at),signIn(lina,'reviewer@example.com',at),signIn(viewer,'viewer@example.com',at)]);
 await expect(viewer.locator('main .ro-line')).toBeVisible({timeout:20000});
 for(const each of [page,nour,lina,viewer]) await expect(each.locator('.strip')).toHaveCount(0);
 // Omar sets a goal: his own message in the goal's words. Its next Turn is held, so it stays at work.
 fake.settings.liveHold=true; const sent=runs().length;
 await type(page,'/goal Draft the launch plan'); const first=await asked(sent);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Draft the launch plan'})).toHaveCount(1,{timeout:20000});
 for(const each of [page,nour,lina,viewer]) { await expect(row(each,'goal')).toContainText('Draft the launch plan',{timeout:20000}); await expect(state(each,'goal')).toHaveAttribute('data-goal-state','active'); }
 // Nour pauses it; Omar, whose goal it is, sees it paused.
 await act(nour,'goal','Pause');
 for(const each of [page,lina,viewer]) await expect(state(each,'goal')).toHaveAttribute('data-goal-state','paused',{timeout:20000});
 fake.settings.release(first); fake.settings.liveHold=false;
 // Nour, a Manager, sets a loop: her words alone are answered, and its row is everyone's.
 await type(nour,'/loop 5m Check the campaign inbox');
 for(const each of [page,nour,lina,viewer]) await expect(row(each,'loop')).toContainText('Check the campaign inbox',{timeout:20000});
 await expect(row(page,'loop')).toContainText('Every 5 min'); await expect(row(page,'loop')).toContainText('of 100');
 await expect(lines(page,'loopTurn')).toHaveText('Loop, run 1',{timeout:20000});
 await expect(row(page,'loop')).toContainText('Next at',{timeout:20000});
 // While the goal is active the loop waits for it, and says so.
 fake.settings.liveHold=true; const before=turns().length;
 await act(page,'goal','Resume'); await expect(state(viewer,'loop')).toHaveAttribute('data-loop-state','waiting',{timeout:20000});
 await begun(before); await open(viewer,'loop'); await expect(row(viewer,'loop')).toContainText('It runs again once the goal is done, paused or cleared.');
 await nour.screenshot({path:'test-results/screenshots/team-chat-shelf-desktop.png'});
 // Lina, a Contributor, pauses the loop and has no Resume on it, by the button or by hand; nor may she set one.
 await act(lina,'loop','Pause'); await expect(state(nour,'loop')).toHaveAttribute('data-loop-state','paused',{timeout:20000});
 await expect(row(lina,'loop').getByRole('button',{name:'Resume',exact:true})).toHaveCount(0); await expect(row(lina,'loop')).toContainText('A Manager or an Administrator can resume it.');
 expect((await post(lina,'loop.resume')).status()).toBe(403); expect(team().control(session()).loop!.status).toBe('paused');
 expect(await (await lina.request.post('/api/team-chat-commands',{data:{company,agent,text:'/loop 5m look',sendKey:randomUUID()}})).json()).toEqual({state:'refused',name:'/loop',who:'manager'});
 // The Viewer reads both rows, has no button, and a call by hand is refused.
 for(const kind of ['goal','loop'] as const) { await open(viewer,kind); await expect(row(viewer,kind).locator('.sbody')).toBeVisible(); await expect(row(viewer,kind).locator('.sbody button')).toHaveCount(0); }
 for(const what of ['goal.pause','goal.clear','loop.stop']) expect((await post(viewer,what)).status()).toBe(403);
 expect((await viewer.request.post('/api/team-chat-commands',{data:{company,agent,text:'/goal mine',sendKey:randomUUID()}})).status()).toBe(403);
 expect(team().control(session()).goal!.status).toBe('active');
 // Lina clears Omar's goal and stops Nour's loop: the shelf goes from every screen, and stays gone after a reload.
 await act(lina,'goal','Clear'); await row(lina,'goal').getByRole('button',{name:'Clear goal',exact:true}).click(); await expect(row(page,'goal')).toHaveCount(0,{timeout:20000});
 await act(lina,'loop','Stop'); await row(lina,'loop').getByRole('button',{name:'Stop loop',exact:true}).click();
 for(const each of [page,nour,lina,viewer]) await expect(each.locator('.strip')).toHaveCount(0,{timeout:20000});
 release(); await page.reload(); await expect(box(page)).toBeVisible({timeout:20000}); await expect(page.locator('.strip')).toHaveCount(0);
 // Nothing of either is in gtmworks's database.
 const tables=(await laneRowsAsync<{name:string}>(`select format('%I.%I',schemaname,tablename) as name from pg_tables where schemaname='public'`)).map(one=>one.name);
 expect(await laneRowsAsync(tables.map(table=>`select '${table}' as name from ${table} each where each::text ~ 'Draft the launch plan|Check the campaign inbox'`).join(' union all '))).toHaveLength(0);
 await Promise.all([nour.close(),lina.close(),viewer.close()]);
});

test('Stop is Stop: no Turn of a goal or a loop begins behind it until someone resumes, a Member\'s message in between is answered, and each such Turn is one line',async({page})=>{
 test.setTimeout(180000);
 await keepLive(page); fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',at); await expect(box(page)).toBeVisible({timeout:20000});
 // Every Turn is held where it begins and let go by hand, one at a time, however slow the page is.
 const stop=page.locator('.composer__send.is-stop'); const bubble=(words:string)=>page.locator('.msg[data-author=agent] .bubble').filter({hasText:words});
 const goalsBefore=await lines(page,'goalTurn').count(); const loopsBefore=await lines(page,'loopTurn').count(); const start=turns().length;
 let sent=runs().length; await type(page,'/goal Write four posts'); fake.settings.release(await asked(sent));
 await begun(start); await expect(row(page,'goal')).toContainText('Write four posts',{timeout:20000}); await expect(lines(page,'goalTurn')).toHaveCount(goalsBefore+1,{timeout:20000}); await expect(lines(page,'goalTurn').last()).toHaveText('Went on with the goal');
 await stop.click(); await expect(state(page,'goal')).toHaveAttribute('data-goal-state','paused',{timeout:20000}); await expect(stop).toHaveCount(0,{timeout:20000});
 // The stopped Turn over, a message is answered and its end, where a goal goes on, begins nothing; nor does the goal asked to go on.
 fake.settings.reply=()=>'Nothing else runs.'; sent=runs().length; await type(page,'What runs now?'); fake.settings.release(await asked(sent));
 await expect(bubble('Nothing else runs.')).toHaveCount(1,{timeout:20000}); await expect(stop).toHaveCount(0,{timeout:20000});
 expect(team().goOn(session())).toBe(false); expect(turns().length).toBe(start+1);
 await act(page,'goal','Resume'); const resumed=await begun(start+1); await expect(state(page,'goal')).toHaveAttribute('data-goal-state','active',{timeout:20000});
 // A Member writes while the goal is worked on: answered, and the goal goes on after it.
 fake.settings.reply=(input:string)=>/300/.test(input)?'The budget is 300, noted.':'Done with that part.';
 sent=runs().length; await type(page,'The budget is 300'); await expect.poll(()=>runs().length,{timeout:20000}).toBeGreaterThan(sent);
 fake.settings.release(resumed); fake.settings.release(await asked(sent)); await expect(bubble('The budget is 300, noted.')).toHaveCount(1,{timeout:20000});
 const after=await begun(start+2); await expect(lines(page,'goalTurn')).toHaveCount(goalsBefore+3,{timeout:20000});
 const clear=async(turn:string)=>{ await act(page,'goal','Clear'); await row(page,'goal').getByRole('button',{name:'Clear goal',exact:true}).click(); await expect(row(page,'goal')).toHaveCount(0,{timeout:20000}); fake.settings.release(turn); await expect(stop).toHaveCount(0,{timeout:20000}); };
 await clear(after);
 // A goal with a completion contract, and a loop with a condition that ends it; the loop's run is stopped as a goal's Turn is.
 sent=runs().length; await type(page,'/goal Plan the week -- outcome: five dated posts; verification: the file is there'); fake.settings.release(await asked(sent));
 const contract=await begun(start+3); await expect(lines(page,'goalTurn')).toHaveCount(goalsBefore+4,{timeout:20000}); await clear(contract);
 await type(page,'/loop 1s Watch the inbox --until the inbox is empty');
 await begun(start+4); await expect(lines(page,'loopTurn')).toHaveCount(loopsBefore+1,{timeout:20000}); await expect(lines(page,'loopTurn').last()).toHaveText('Loop, run 1');
 await stop.click(); await expect(state(page,'loop')).toHaveAttribute('data-loop-state','paused',{timeout:20000}); await expect(stop).toHaveCount(0,{timeout:20000});
 // A run that falls due begins nothing.
 expect(team().run(session())).toBe(false); expect(turns().length).toBe(start+5);
 fake.settings.reply=()=>'The inbox is empty.\n\nLOOP_COMPLETE'; await act(page,'loop','Resume'); fake.settings.release(await begun(start+5));
 await expect(state(page,'loop')).toHaveAttribute('data-loop-state','done',{timeout:20000}); await expect(bubble('The inbox is empty.')).toHaveCount(1,{timeout:20000}); await expect(bubble('The inbox is empty.')).toHaveText('The inbox is empty.');
 await act(page,'loop','Clear'); await expect(page.locator('.strip')).toHaveCount(0,{timeout:20000});
 // The reply's words come live, the line with the session's read at the Turn's end, a moment after on a slow network (#5395).
 await expect(lines(page,'loopTurn')).toHaveCount(loopsBefore+2,{timeout:20000});
 // Live, on the live read, in what the page is answered and after a reload: one line each, and no word of the instructions.
 const drawn=async()=>[await lines(page,'goalTurn').count(),await lines(page,'loopTurn').allTextContents()] as const;
 const [goals,loops]=await drawn(); expect(goals).toBe(goalsBefore+4); expect(loops.slice(loopsBefore)).toEqual(['Loop, run 1','Loop, run 2']);
 await expect(page.locator('.team-body')).not.toContainText(instructions);
 const live=await page.evaluate(()=>(window as unknown as {live:string}).live); expect(live).toContain('"shelf"'); expect(live).not.toMatch(instructions);
 expect(await (await page.request.get(`/api/team-chat?company=${company}&agent=${agent}`)).text()).not.toMatch(instructions);
 await page.reload(); await expect(lines(page,'loopTurn').last()).toHaveText('Loop, run 2',{timeout:20000});
 expect(await drawn()).toEqual([goals,loops]); await expect(page.locator('.team-body')).not.toContainText(instructions);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:/Continuing|Loop, run/})).toHaveCount(0);
});

test('on a phone the shelf starts folded with the box and the last message on screen, whatever the goal\'s length; an Engine that is away or needs its update leaves the chat open and an act says so',async({page})=>{
 test.setTimeout(150000);
 await page.setViewportSize({width:390,height:844});
 const arabic='اكتب خطة إطلاق كاملة للمنتج الجديد مع جدول أسبوعي ومسؤول لكل خطوة وميزانية مفصلة لكل قناة '.repeat(5).trim(); const english='Check every campaign and report what changed since the last run, with its owner, its budget and its next step. '.repeat(4).trim();
 await signIn(page,'omar@example.com',at); await expect(box(page)).toBeVisible({timeout:20000});
 team().set(session(),{goal:{title:arabic,status:'paused',paused_reason:'user-paused',turns_used:3,max_turns:250,contract:{},subgoals:[],gates:[],created_at:1},
  loop:{prompt:english,status:'active',mode:'interval',interval_seconds:3600,times:0,until:'',max_ticks:100,ticks_fired:2,created_at:1,last_fired_at:1,next_due_at:Date.now()/1000+3600,awaiting_response:false}});
 const fold=page.locator('.shelf-fold'); await expect(fold).toBeVisible({timeout:20000}); await expect(page.locator('[data-shelf]')).toHaveCount(0);
 await expect(box(page)).toBeInViewport(); await expect(page.locator('.turns > li').last()).toBeInViewport();
 await page.screenshot({path:'test-results/screenshots/team-chat-shelf-phone.png'});
 await fold.click(); await open(page,'goal'); await expect(row(page,'goal').locator('.sbody__t')).toHaveText(arabic); await expect(row(page,'goal').locator('.sbody__t')).toHaveCSS('direction','rtl');
 await open(page,'loop'); await expect(row(page,'loop').locator('.sbody__t')).toHaveText(english);
 await expect(box(page)).toBeInViewport(); expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/screenshots/team-chat-shelf-phone-open.png'});
 // An earlier plugin: the act and the command both say the Agents need their update.
 fake.settings.noTeamControl=true;
 await act(page,'loop','Pause'); await expect(row(page,'loop').getByRole('alert')).toContainText(/update/i,{timeout:20000}); expect(team().control(session()).loop!.status).toBe('active');
 await type(page,'/goal Something else'); await expect(page.locator('.composer-error')).toContainText(/update/i,{timeout:20000}); await expect(box(page)).toHaveValue('/goal Something else'); await box(page).fill('');
 // Opened by a server that has read nothing of the chat yet: the watch it keeps a moment for the next reader still knows the shelf.
 const afresh=async()=>{ await page.goto('about:blank'); await expect.poll(()=>fake.settings.teamWatches.every(watch=>watch.socket.readyState===watch.socket.CLOSED),{timeout:20000}).toBe(true); };
 await afresh(); const read=fake.settings.teamControls.length;
 await page.goto(at); await expect(box(page)).toBeVisible({timeout:20000}); await expect.poll(()=>fake.settings.teamControls.length,{timeout:20000}).toBeGreaterThan(read); await expect(page.locator('.strip')).toHaveCount(0);
 // The Engine away: the chat opens with no shelf, which comes once the Engine answers.
 await afresh(); fake.settings.noTeamControl=false; fake.settings.chatRefused=true;
 await page.goto(at); await expect(box(page)).toBeVisible({timeout:20000}); await expect(page.locator('.strip')).toHaveCount(0);
 fake.settings.chatRefused=false; await expect(fold).toBeVisible({timeout:30000}); await fold.click();
 // Away again: an act on what is shown says it failed.
 fake.settings.chatRefused=true; for(const each of fake.settings.chat.sockets as Set<{terminate?:()=>void}>) each.terminate?.();
 fake.settings.teamCallGate=new Promise(()=>{}); await act(page,'loop','Pause');
 await expect(row(page,'loop').getByRole('alert')).toContainText('The Agent did not answer, so nothing changed.',{timeout:30000}); fake.settings.teamCallGate=null;
});

test('the sub-agents working on the chat are on every Member\'s shelf, one who opens it mid-work included; one is stopped alone, and a Viewer has no Stop',async({page,browser})=>{
 test.setTimeout(150000);
 const arabic='أعدّ قائمة بمنشورات الأسبوع القادم';
 const tasks=[{goal:'Count the posts of last month',context:'DELAY 1\nCALL skills_list {}\nDELAY 1\nREPLY counted'},{goal:arabic,context:'DELAY 1\nREPLY listed'}];
 fake.settings.liveSteps=()=>[{tool:'delegate_task',args:{tasks}}];
 await signIn(page,'omar@example.com',at); await expect(box(page)).toBeVisible({timeout:20000});
 // The stream numbers on across the Turns, as the Engine's does, so what starts now is not taken for a frame played back.
 fake.settings.chat.watch.keep(session());
 await type(page,'Hand this out');
 const rows=(each:Page)=>each.locator('[data-shelf] [data-shelf-subagent]');
 const subRow=(each:Page,goal:string)=>rows(each).filter({hasText:goal});
 const release=async(goal:string)=>{ const id=await subRow(page,goal).getAttribute('data-subagent'); (fake.settings.chat as unknown as {release:(id:string)=>void}).release(id!); };
 await expect(rows(page)).toHaveCount(2,{timeout:20000});
 await expect(page.locator('.msg[data-author=agent] .bubble').filter({hasText:'Done with that part.'}).last()).toBeVisible({timeout:20000});
 await release('Count the posts');
 await expect(subRow(page,'Count the posts').locator('[data-sub-count]')).toHaveText('1 step',{timeout:20000});
 // Members who open the chat now see the same rows.
 const [nour,viewer]=await Promise.all([browser.newPage(),browser.newPage()]);
 await Promise.all([signIn(nour,'manager@example.com',at),signIn(viewer,'viewer@example.com',at)]);
 for(const each of [nour,viewer]) { await expect(rows(each)).toHaveCount(2,{timeout:20000}); await expect(subRow(each,'Count the posts').locator('[data-sub-count]')).toHaveText('1 step'); await expect(subRow(each,arabic).locator('[data-sub-state]')).toHaveText(/^Working · \d+:\d\d$/); }
 await expect(viewer.getByRole('button',{name:/^Stop /})).toHaveCount(0);
 const id=await subRow(page,arabic).getAttribute('data-subagent');
 expect((await viewer.request.post('/api/team-chat-shelf',{data:{company,agent,act:'subagent.stop',subagent:id}})).status()).toBe(403);
 await nour.setViewportSize({width:1440,height:900}); await nour.screenshot({path:'test-results/screenshots/team-chat-subagents-desktop.png'});
 await nour.setViewportSize({width:390,height:844}); await nour.reload(); await expect(box(nour)).toBeVisible({timeout:20000});
 const fold=nour.locator('.shelf-fold'); await expect(fold).toContainText('2 sub-agents working',{timeout:20000}); await fold.click(); await expect(rows(nour)).toHaveCount(2);
 await nour.screenshot({path:'test-results/screenshots/team-chat-subagents-phone.png'});
 // Nour stops one: that one alone, on every screen.
 await subRow(nour,arabic).getByRole('button',{name:`Stop ${arabic}`}).click();
 for(const each of [page,nour,viewer]) await expect(subRow(each,arabic).locator('[data-sub-state]')).toContainText('Stopped',{timeout:20000});
 await expect(subRow(page,'Count the posts').locator('[data-sub-state]')).toContainText('Working');
 await release('Count the posts');
 for(const each of [page,nour,viewer]) await expect(subRow(each,'Count the posts').locator('[data-sub-state]')).toContainText('Done',{timeout:20000});
 await Promise.all([nour.close(),viewer.close()]);
});
