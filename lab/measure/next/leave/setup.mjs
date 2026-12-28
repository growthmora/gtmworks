// Layla's plate before she goes: six cards on two boards, a question to her on one, two Tasks in review and one asking,
// a Routine for her, a private chat half done, and what she wrote in the Team chat.
import { signIn, origin, door, answer, sql, company, cid, maya, layla, jonah, writer, profile, boardId, PRIVATE, scout, scoutProfile, CARDS, TASKS, QUESTION, HALF, pause, main, box, B } from './lib.mjs';
await import('./clean.mjs');
// A board of her own that Jonah is not on, and an Agent he does not see.
const theo=sql(`select id from public.people where name='Theo Park'`);
sql(`set session_replication_role=replica;
 with b as (insert into plan_board.boards(id,company_id,name,made_by,made_at,visibility,cards_numbered) values (gen_random_uuid(),'${cid}','${PRIVATE}','${layla}',now(),'private',0) returning id),
 m as (insert into plan_board.members(company_id,board_id,person_id,role,added_by) select '${cid}',b.id,p.id,p.role,'${layla}' from b, (values ('${layla}'::uuid,'admin'),('${maya}'::uuid,'admin')) p(id,role) returning 1)
 insert into plan_board.lists(id,company_id,board_id,name,position,created_by,created_at) select gen_random_uuid(),'${cid}',b.id,l.name,l.at,'${layla}',now() from b,(values ('Brief & Copy',1000000000000),('Review',2000000000000)) l(name,at);
 delete from public.member_agent_access where company_id='${cid}' and person_id='${jonah}' and agent_id='${scout}';`);
for(const [board,name,days] of CARDS) { const b=boardId(board);
 sql(`set session_replication_role=replica;
 with l as (select id from plan_board.lists where board_id='${b}' and name='Brief & Copy'), c as (insert into plan_board.cards(company_id,board_id,list_id,name,position,created_by,due_at,number)
  select '${cid}','${b}',l.id,'${name}',(select coalesce(min(position),1000000)/2 from plan_board.cards where list_id=l.id),'${layla}',now()+interval '${days} days',(select coalesce(max(number),0)+1 from plan_board.cards where board_id='${b}') from l returning id)
 insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) select '${cid}','${b}',c.id,'${layla}','${layla}' from c;`); }
// The question to her, asked by Maya on the first card, as a person asks it.
const m=await signIn('maya.chen@example.com'); const first=sql(`select id from plan_board.cards where name='${CARDS[0][1]}'`);
await m.page.goto(`${company}/plan/c/${first}`); const write=B(m.page).locator('.comment-write').first(); await write.waitFor({timeout:30000}); await pause(m.page,1000); await write.click();
const input=B(m.page).locator('.comment-input').first(); await input.click(); await m.page.keyboard.type('@layla',{delay:40}); await pause(m.page,800); await m.page.keyboard.press('Enter'); await m.page.keyboard.type(' '+QUESTION); await m.page.keyboard.press('Control+Enter'); await B(m.page).locator('.comment-text').filter({hasText:'which photo'}).first().waitFor(); await pause(m.page,800); await m.browser.close();
const l=await signIn('layla.haddad@example.com'); const p=l.page;
// Three Tasks of hers.
for(const title of Object.values(TASKS)) { await p.goto(`${company}/work/kanban`); await p.locator('.kcard').first().waitFor({timeout:30000}); await pause(p,1200);
 await p.getByRole('button',{name:/New task/i}).first().click(); const d=p.locator('dialog[open]').last(); await d.getByLabel('Title').fill(title);
 await d.getByRole('button',{name:'Add task'}).click(); await p.locator('.kcard').filter({hasText:title}).first().waitFor({timeout:15000}); await pause(p,800); }
const made=await door(`const k=fake.settings.kanban, out=[]; for(const [title,how] of [[${JSON.stringify(TASKS.review1)},'review'],[${JSON.stringify(TASKS.review2)},'review'],[${JSON.stringify(TASKS.question)},'ask']]) { const t=k.tasks.find(t=>t.title===title); const who=how==='ask'?'${scoutProfile}':'${profile}'; t.assignee=who; t.status='running'; k.run(t.id,{profile:who}); if(how==='review') k.requestReview(t.id,'Done: '+title+'. Please look.'); else k.block(t.id,{reason:'Which farm should the story follow, Huila or Sidama?',kind:'needs_input'}); out.push([t.id,t.status,t.assignee]); } return out;`);
console.log('tasks',JSON.stringify(made));
// A Routine for her, which sends its result to the Team chat.
await door(`const list=fake.settings.cron.get('${scoutProfile}')??fake.settings.cron.set('${scoutProfile}',[]).get('${scoutProfile}'); list.push({...fake.settings.cron.get('${profile}')[0],id:'a1b2c3d4e5f6',name:'Hl Friday summary for Layla',prompt:'Hl every Friday send Layla a summary of what was published and what waits.',schedule:{kind:'cron',expr:'0 16 * * 5',display:'0 16 * * 5'},schedule_display:'0 16 * * 5',deliver:'bot-chat'}); return 0;`);
// Her private chat, the text half done.
await answer('Hl draft the tasting invite','Hello: "The autumn roast is in. Come and taste it with us."\nThe day: "Saturday 17 October, 10:00 to 13:00, at the roastery."\nHow to book: still to do, you said you would tell me whether people reply to the email or use a form.');
await p.goto(`${company}/chat/${scout}`); await box(p).waitFor(); await pause(p,1500); await box(p).fill(HALF); await p.keyboard.press('Enter'); await p.getByText('still to do').first().waitFor({timeout:20000}); await pause(p,1500);
console.log('private chat',p.url());
// What is still open, in the Team chat with Lead.
await answer('Hl before I go','Noted.');
await p.goto(company); await p.waitForURL(/\/team\//); await box(p).waitFor(); await pause(p,1500); await box(p).fill('Hl before I go: still open are the window poster (needs a photo), the booking line of the tasting invite, and two reviews on the Kanban board.'); await p.keyboard.press('Enter'); await pause(p,3000);
await l.browser.close(); console.log('set');
