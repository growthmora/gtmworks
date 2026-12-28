// The invented work twentysecond.mjs finds: chats in the four Companies, two of them waiting on a question, a Task for review in
// two, and a Plan board with one card in rs-learning. prepare.sh runs it, with engines.mjs up; all of it begins "Qv".
import { execFileSync } from 'node:child_process';
import { signIn, origin } from '../walk.mjs';

const sql=text=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8'}).trim();
const company=slug=>sql(`select id from public.companies where slug='${slug}'`);
const omar=sql(`select id from auth.users where email='omar@example.com'`), learning=company('rs-learning');
const board='9f000000-0000-4000-8000-000000000001', list='9f000000-0000-4000-8000-000000000002', card='9f000000-0000-4000-8000-000000000003';
sql(`set session_replication_role=replica;
insert into plan_board.boards(id,company_id,name,made_by,made_at,visibility,cards_numbered) values ('${board}','${learning}','Qv January launch','${omar}',now(),'company',1);
insert into plan_board.lists(id,company_id,board_id,name,position,created_by,created_at) values ('${list}','${learning}','${board}','Doing',1000000,'${omar}',now());
insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by,created_at,description,number) values ('${card}','${learning}','${board}','${list}','Qv confirm the webinar date',1000000,'${omar}',now(),'Pick the day with the client.',1);
insert into plan_board.members(company_id,board_id,person_id,role,added_by) values ('${learning}','${board}','${omar}','admin','${omar}');`);

const {page,browser}=await signIn('omar@example.com'); page.setDefaultTimeout(20000);
const box=()=>page.locator('.app-content').getByRole('textbox',{name:'Message',exact:true}).first();
/** A new private chat with the Company's main Agent: the first line is its name, the rest what the fake Engine plays. */
const say=async(slug,words,until)=>{ await page.goto(`${origin}/c/${slug}/chat`); await box().waitFor(); await page.waitForTimeout(1500); await box().fill(words); await page.keyboard.press('Enter'); await until().waitFor({timeout:30000}); await page.waitForTimeout(2000); };
const text=part=>()=>page.getByText(part).last(), asked=question=>()=>page.getByRole('group',{name:question});
const angles=Array.from({length:40},(_,n)=>`${n+1}. Angle ${n+1}: one short line on the roast and why it is worth opening this week.`).join('\n\n');
await say('copperleaf-coffee','Qv subscriber welcome note\nREPLY Warm, short, and one clear next step. Say what arrives in the first box and when it ships.',text('Warm, short, and one clear'));
await say('copperleaf-coffee','Qv tasting night invite\nREPLY Saturday, ten to one. Bring a friend and your own cup.',text('Saturday, ten to one'));
await say('copperleaf-coffee',`Qv newsletter angles\nREPLY Forty angles. ${angles}`,text('Angle 40:'));
await say('rs-learning','Qv webinar outline for the January cohort\nREPLY Three parts: the problem, the method, the offer.',text('Three parts: the problem'));
await say('rs-learning','Qv ad set for the January cohort\nCALL clarify {"question":"Qv which audience first?","choices":["Founders","Managers"]}\nREPLY Done for that audience.',asked('Qv which audience first?'));
await say('rs-consultations','Qv proposal for the clinic retainer\nREPLY A three month retainer, reviewed monthly, with one named contact.',text('A three month retainer'));
await say('aleem','Qv bakery calendar for Ramadan\nCALL clarify {"question":"Qv which week does it start?","choices":["First week","Second week"]}\nREPLY Planned from that week.',asked('Qv which week does it start?'));
await browser.close();

for(const [slug,title,body,summary] of [
 ['rs-learning','Qv landing page copy for the January cohort','Write the hero, three benefits and the button.','Hero, three benefits and the button are written. Which benefit leads?'],
 ['rs-consultations','Qv case study draft for the clinic','One page: before, what we did, after.','One page is written; the numbers in it need your check.']]) {
 const profile=`co-${company(slug).replaceAll('-','')}`;
 const answer=await fetch('http://127.0.0.1:8656/eval',{method:'POST',body:JSON.stringify({code:`const k=engines[${JSON.stringify(slug)}].settings.kanban, profile=${JSON.stringify(profile)}; const id=k.task({title:${JSON.stringify(title)},status:'running',assignee:profile,body:${JSON.stringify(body)}}).id; k.run(id,{profile}); k.requestReview(id,${JSON.stringify(summary)}); return id;`})});
 if(!answer.ok) throw new Error(await answer.text());
}
