import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1488: the cards a Turn leaves in a private Conversation whose Turns run on the Engine's socket (ADR 0046): a sub-agent
// the Turn handed work to, which fills live and shows the same after a reload; the files the Turn changed, each opening as
// a file the Agent's reply names does; and the line where the Engine compacted a message it can no longer show. The fake
// Engine plays them as the probe recorded the pinned Engine (docs/engine-probes/conversation-socket.md, section 7): a
// sub-agent's goal is played line by line after its Turn ended, and a DELAY line holds it there until the test releases
// it, so no step here waits a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

// A new Conversation, with the session `session` (none: its first send makes one on the Engine).
const fresh=(session:string|null=null)=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',${session?`'${session}'`:'null'})`);
 return conversation;
};
const opened=async(page:Page,conversation:string)=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
// The sub-agent's goal held where it is until the test lets it go on.
const release=async(id:string)=>{
 const chat=fake.settings.chat as {held:Map<string,()=>void>,release:(id:string)=>boolean};
 await expect.poll(()=>chat.held.has(id),{timeout:20000}).toBe(true);
 chat.release(id);
};

test('a Turn that hands work to a sub-agent shows its card, which fills live as it works and shows the same after a reload',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await opened(page,conversation);
 const goal='Draft three week-2 ideas\nfrom the launch report';
 const context=['CALL read_file {"path":"report"}','CALL web_search {"query":"stockists"}','DELAY 1',
  'CALL web_search {"query":"reels"}','CALL write_file {"path":"ideas"}','DELAY 1','REPLY Three ideas are in week-2-ideas.md.'].join('\n');
 await send(page,`CALL delegate_task ${JSON.stringify({goal,context})}\nREPLY I handed the ideas to a sub-agent.`);
 await expect(page.locator('.msg[data-author=agent]').first()).toContainText('I handed the ideas to a sub-agent.',{timeout:20000});
 const card=page.locator('[data-card=subagent]');
 await expect(card).toHaveCount(1,{timeout:20000});
 await expect(card.locator('.tcard__t')).toHaveText('Draft three week-2 ideas');
 await expect(card.locator('.tcard__m')).toHaveText('Sub-agent for Ads');
 await expect(card.locator('.tcard__task')).toHaveText('from the launch report');
 await expect(card.locator('.tcard__end')).toHaveText('Working');
 // Its Steps so far, the newest with the caret.
 const relay=card.locator('.relay li');
 await expect(relay).toHaveText(['read_file · report','web_search · stockists'],{timeout:20000});
 await expect(relay.last()).toHaveClass('is-now');
 const id=String(await card.getAttribute('data-subagent'));
 // It goes on while the page watches: the newest three show, the rest one press away.
 await release(id);
 await expect(relay).toHaveText(['web_search · stockists','web_search · reels','write_file · ideas'],{timeout:20000});
 await expect(card.locator('.tcard__end')).toHaveText('Working');
 await card.getByRole('button',{name:'Show all 4 lines'}).click();
 await expect(relay).toHaveCount(4);
 await card.getByRole('button',{name:'Show the last 3 lines'}).click();
 await expect(relay).toHaveCount(3);
 // Done: its result in one line and how long it took; what it did one press away.
 await release(id);
 await expect(card).toHaveAttribute('data-state','done',{timeout:20000});
 await expect(card.locator('.tcard__end')).toHaveText(/^Done · \d+ sec$/);
 await expect(card.locator('.tcard__out')).toHaveText('Three ideas are in week-2-ideas.md.');
 await expect(relay).toHaveCount(0);
 await card.getByRole('button',{name:'What it did'}).click();
 await expect(relay).toHaveCount(4);
 // The Engine answers the result in a Turn of its own, which the page reads on to; the Engine's row of the result is
 // never drawn as the person's message.
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('(status=completed)',{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 await expect(page.locator('.msg[data-author=person]')).not.toContainText('ASYNC DELEGATION');

 await page.reload();
 const again=page.locator('[data-card=subagent]');
 await expect(again).toHaveAttribute('data-state','done',{timeout:20000});
 await expect(again.locator('.tcard__t')).toHaveText('Draft three week-2 ideas');
 await expect(again.locator('.tcard__end')).toHaveText(/^Done · \d+ sec$/);
 await expect(again.locator('.tcard__out')).toHaveText('Three ideas are in week-2-ideas.md.');
 await again.getByRole('button',{name:'What it did'}).click();
 await expect(again.locator('.relay li')).toHaveText(['read_file · report','web_search · stockists','web_search · reels','write_file · ideas']);
});

test('a Turn that wrote two files ends with 2 files changed naming them, and each opens as the Agent\'s file does',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await opened(page,conversation);
 const write=(path:string,content:string)=>`CALL write_file ${JSON.stringify({path:`/work/${profile}/${path}`,content})}`;
 await send(page,`${write('report.md','# Report\none\ntwo\n')}\n${write('plans/week-2.md','a\nb\n')}\nREPLY Both are written.`);
 const reply=page.locator('.msg[data-author=agent]').last();
 await expect(reply).toContainText('Both are written.',{timeout:20000});
 const card=reply.locator('[data-card=files-changed]');
 await expect(card.locator('.tcard__t')).toHaveText('2 files changed');
 await expect(card.locator('.tcard__m')).toHaveText('2 new · 0 edited');
 await expect(card.locator('.tcard__head .diffn')).toHaveText('+5−0');
 // Folded until opened.
 const rows=card.locator('.flist li');
 await expect(rows.first()).toBeHidden();
 await card.locator('.tcard__head').click();
 await expect(card.locator('.tcard__head')).toHaveAttribute('aria-expanded','true');
 await expect(rows.locator('.flist__p')).toHaveText(['report.md','plans/week-2.md']);
 await expect(rows.locator('.tag')).toHaveText(['New','New']);
 await expect(rows.locator('.diffn')).toHaveText(['+3−0','+2−0']);
 // No path of the Engine's is drawn.
 expect(await card.innerHTML()).not.toMatch(/\/work\/|co-/);
 const href=String(await rows.first().locator('a').getAttribute('href'));
 expect(href).toMatch(new RegExp(`^/c/rs-learning/files/conversation/${conversation}/c\\d+-0$`));
 expect(await (await page.request.get(href)).text()).toBe('# Report\none\ntwo\n');
 expect((await page.request.get(href.replace(/-0$/,'-5'))).status(),'a row has only the files its diff names').toBe(404);

 // An edit: the file it changed is Edited, with its own counts; one outside the Agent's own folder is named alone and does
 // not open.
 await send(page,`CALL patch ${JSON.stringify({path:`/work/${profile}/report.md`,old_string:'one',new_string:'one and a half'})}\nCALL write_file ${JSON.stringify({path:'/work/shared/notes.md',content:'x\n'})}\nREPLY Edited.`);
 const edited=page.locator('.msg[data-author=agent]').last();
 await expect(edited).toContainText('Edited.',{timeout:20000});
 const second=edited.locator('[data-card=files-changed]');
 await expect(second.locator('.tcard__t')).toHaveText('2 files changed');
 await expect(second.locator('.tcard__m')).toHaveText('1 new · 1 edited');
 await second.locator('.tcard__head').click();
 const lines=second.locator('.flist li');
 await expect(lines.locator('.flist__p')).toHaveText(['report.md','notes.md']);
 await expect(lines.locator('.tag')).toHaveText(['Edited','New']);
 await expect(lines.locator('.diffn')).toHaveText(['+1−1','+1−0']);
 await expect(lines.nth(1).locator('a')).toHaveCount(0);
 expect(await (await page.request.get(String(await lines.first().locator('a').getAttribute('href')))).text()).toBe('# Report\none and a half\ntwo\n');
 // A Turn that changed no file leaves no card.
 await send(page,'REPLY Nothing to change.');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Nothing to change.',{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').last().locator('[data-card=files-changed]')).toHaveCount(0);
});

test('where the Engine compacted messages it can no longer show, one plain line says so and the rest reads as before',async({page})=>{
 test.setTimeout(120000);
 const now=new Date(); const pad=(n:number)=>String(n).padStart(2,'0');
 const session=`${now.getUTCFullYear()}${pad(now.getUTCMonth()+1)}${pad(now.getUTCDate())}_000000_${randomUUID().slice(0,6)}`;
 // The rows a compaction archived (`compacted`, as the read with include_compacted gives them, line 11.9), here with no
 // words left; the Engine's summary carried by a hidden assistant row with a call (11.10); then the session goes on.
 fake.settings.sessions.set(session,{profile,started_at:1,messages:[
  {id:901,role:'user',content:'',active:0,compacted:1,timestamp:1},
  {id:902,role:'assistant',content:'',active:0,compacted:1,timestamp:2},
  {id:903,role:'user',content:'',active:0,compacted:1,timestamp:3},
  {id:904,role:'assistant',content:'[PRIOR CONTEXT — for reference only; not a new message]\n\n[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted.',display_kind:'hidden',active:1,compacted:0,
   tool_calls:[{id:'call_1',type:'function',function:{name:'skills_list',arguments:'{}'}}],finish_reason:'tool_calls',timestamp:4},
  {id:905,role:'tool',tool_call_id:'call_1',tool_name:'skills_list',content:'{"success": true, "skills": []}',active:1,compacted:0,timestamp:5},
  {id:906,role:'assistant',content:'The first answer still here.',finish_reason:'stop',active:1,compacted:0,timestamp:6},
  {id:907,role:'user',content:'And the next question?',active:1,compacted:0,timestamp:7},
  {id:908,role:'assistant',content:'The next answer.',finish_reason:'stop',active:1,compacted:0,timestamp:8},
 ]});
 const conversation=fresh(session);
 await opened(page,conversation);
 const thread=page.locator('ol.turns > li');
 await expect(thread.filter({hasText:'The next answer.'})).toHaveCount(1,{timeout:20000});
 const line=page.locator('li[data-kind=compacted]');
 await expect(line).toHaveCount(1);
 await expect(line).toHaveText('A message here was compacted to save room. It can no longer be shown.');
 await expect(thread.first()).toHaveAttribute('data-kind','compacted');
 await expect(page.locator('.msg[data-author=person] .bubble')).toHaveText(['And the next question?']);
 await expect(page.locator('.msg[data-author=agent] .bubble')).toHaveText(['The first answer still here.','The next answer.']);
 expect(await page.locator('ol.turns').innerHTML()).not.toMatch(/PRIOR CONTEXT|CONTEXT COMPACTION/);
});
