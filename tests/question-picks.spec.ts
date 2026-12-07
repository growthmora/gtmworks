import { test, expect } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';

// #648, on the app with the lane's fake Hermes: an Agent asks with clarify a question where several may be picked (Omar's
// "Which of them do we make now?", four choices, multi_select). The card draws every choice; the person picks two of the
// four and sends them, which reaches Hermes as the one JSON array it decodes for multi_select, and the card then shows both
// picks, each with its check. A second such question is answered in words, which reach Hermes as written. The Conversation
// is its Agent's Engine session (#883) and each message a Turn on the Engine's chat socket (#1511): the message's own lines
// are what the fake model does (tests/fake-hermes-socket.mjs: CALL, REPLY), the card is the Turn's, and nothing of it is
// kept in gtmworks: the answers are read on the Engine's session.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rs='10000000-0000-0000-0000-000000000001', omar='20000000-0000-0000-0000-000000000001';
const formats=['Reel','Carousel','Story','Post'];

test('a several-pick question draws its choices: two of four picked are sent as one answer and shown with their checks, and typed words answer the next',async({page})=>{
 test.setTimeout(120000);
 const stamp=Date.now(), conversation=randomUUID(), agent=randomUUID();
 const fake=await laneHermes();
 try {
  // The Agent on its own confirmed profile, which the lane's Engine serves, and the Conversation on its Engine session (#883).
  const profile=`ag-${agent.replaceAll('-','')}`, session=`gtmworks-${conversation}`;
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  query(`do $$ begin
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','co-${rs.replaceAll('-','')}',true)
    on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${agent}','${rs}',true);
   insert into public.hermes_agents(id,company_id,connection_id,name,speciality,profile,is_default) values ('${agent}','${rs}','${randomUUID()}','Ads ${stamp}','Ads','${profile}',false);
  end $$;`);
  query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${rs}','${omar}','${agent}','Ads ${stamp}','${session}')`);
  fake.settings.sessions.set(session,{profile,messages:[]});
  await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
  // A message whose Turn asks the several-pick question with clarify, then replies with `reply`.
  const asking=(reply:string)=>`CALL clarify ${JSON.stringify({question:`Which of them do we make now ${stamp}?`,choices:formats,multi_select:true})}\nREPLY ${reply}`;
  const ask=async(message:string,reply:string)=>{
   await page.getByLabel('Message',{exact:true}).fill(`${message}\n${asking(reply)}`);
   await page.getByRole('button',{name:'Send',exact:true}).click();
   // Sending waits for the engine to take the Turn, so it is given longer than a page change.
   await expect(page.locator('.msg[data-author=person]').filter({hasText:message})).toBeVisible({timeout:30000});
  };
  // What each clarify call was answered with, as the Engine's session keeps the tool's answer.
  const answers=()=>(fake.settings.sessions.get(String(JSON.parse(query(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id))?.messages??[])
   .filter((row:{role:string,tool_name?:string})=>row.role==='tool'&&row.tool_name==='clarify').map((row:{content:string})=>JSON.parse(row.content).responses[0].user_response);

  await ask(`Plan the December posts ${stamp}`,`December planned ${stamp}.`);
  const card=page.getByRole('group',{name:`Which of them do we make now ${stamp}?`,exact:true});
  await expect(card).toBeVisible({timeout:20000});
  await expect(card).toContainText('Pick one or more, then send, or write your answer in the message');
  await expect(card.locator('.qcard__opts .opt .opt__t')).toHaveText(formats);
  const send=card.getByRole('button',{name:'Send picks',exact:true});
  await expect(send).toBeDisabled();
  await card.getByRole('button',{name:'Story'}).click();
  await card.getByRole('button',{name:'Reel'}).click();
  await expect(card.getByRole('button',{name:'Reel'})).toHaveAttribute('aria-pressed','true');
  await send.click();
  const answered=page.getByRole('group',{name:`Which of them do we make now ${stamp}?: Answered`,exact:true});
  await expect(answered.locator('.opt.is-chosen .opt__t')).toHaveText(['Reel','Story']);
  await expect(answered.locator('.opt.is-chosen .opt__check')).toHaveCount(2);
  await expect(page.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:`December planned ${stamp}.`})).toBeVisible({timeout:30000});
  // The two picks reached the Engine as the one JSON array it decodes for multi_select.
  expect(answers()).toEqual([['Reel','Story']]);

  // Typed words answer the next several-pick question as written.
  await ask(`Plan the January posts ${stamp}`,`January planned ${stamp}.`);
  await expect(page.getByRole('group',{name:`Which of them do we make now ${stamp}?`,exact:true})).toBeVisible({timeout:20000});
  // The words answer the Turn's question: they are shown on its settled card, not as a message of the person's.
  await page.getByLabel('Message',{exact:true}).fill('Only the reel, this week');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  // Answered in words, the card shows the words as written, with no letter.
  await expect(answered.last().locator('.opt.is-chosen.opt--typed .opt__t')).toHaveText('Only the reel, this week');
  await expect(page.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:`January planned ${stamp}.`})).toBeVisible({timeout:30000});
  // On a several-pick question the words go as written in the one array the Engine decodes for multi_select (#1677).
  expect(answers()).toEqual([['Reel','Story'],['Only the reel, this week']]);
 } finally {
  query(`delete from public.hermes_agents where id='${agent}'`);
  await fake.close();
 }
});
