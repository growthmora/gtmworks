import { test, expect } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';
import { inbox } from './lane.mjs';

// "Waiting on you" (#16; ADR 0013, ADR 0050, #2154): its own page, which holds the reader's own list, never the board's
// first column. The board's moves, places, archive and the Tasks that wait are the Engine's own board's, in the
// kanban-*.spec.ts files; these cases are the list's other rows. The seeded accounts read English.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const rs='10000000-0000-0000-0000-000000000001';
// A waiting item names what it waits on; since the old board left (#1296) an item of a test kind names a Conversation of
// its own, so it opens that chat.
const waitOn=(person:string,title:string,body='')=>query(`with chat as (insert into public.conversations(id,company_id,person_id,agent_name) values (gen_random_uuid(),'${rs}','${person}','Lead') returning id)
 insert into public.waiting_items(company_id,person_id,kind,title,body,conversation_id) select '${rs}','${person}','test_kind','${title}','${body}',id from chat`);
// The sidebar's count has come once it shows a number: the board's Cards that wait on the reader are counted after the
// page's first content (#841), so the list is read whole only then.
const counted=async(page:import('@playwright/test').Page)=>{ const pill=page.locator('.sidebar .sb-count[href$="/approvals"] .sb-count__n'); await expect(pill).toHaveText(/^\d+$/); return Number(await pill.textContent()); };

test('Waiting on you shows exactly the reader\'s own list, items newest first, nothing of the old board, and nothing for someone else',async({page,browser})=>{
 // The lane's fake Engine (#342): the sidebar's count is drawn once the board's read has answered (#3338), so an
 // Engine that is not there would hold the count with no number and this list's count could not be read.
 const fake=await laneHermes();
 // Omar has an item from before and one from after; the Manager has one of their own. The old board is switched off
 // (#846): none of its Cards or approvals is part of the list.
 const omar='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002', stamp=Date.now();
 waitOn(omar,`Older ${stamp}`);
 waitOn(omar,`Newer ${stamp}`);
 waitOn(manager,`For the Manager ${stamp}`);
 query(`update public.waiting_items set created_at=now()-case when title like 'Older%' then interval '2 minutes' else interval '1 minute' end where title in ('Older ${stamp}','Newer ${stamp}')`);
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/approvals');
  const waiting=page.locator('.waiting-list');
  const entries=waiting.locator(':is(.kcard,.mcard)');
  await expect(waiting.locator('.mcard').filter({hasText:`Newer ${stamp}`})).toBeVisible();
  const total=await counted(page);
  await expect(waiting.locator('.kcard[data-card-id]')).toHaveCount(0);
  const order=await entries.evaluateAll(list=>list.map(entry=>entry.textContent||''));
  const at=(match:string)=>order.findIndex(entry=>entry.includes(match));
  expect(at(`Older ${stamp}`)).toBeGreaterThan(at(`Newer ${stamp}`));
  expect(at(`Newer ${stamp}`)).toBeGreaterThanOrEqual(0);
  expect(at(`For the Manager ${stamp}`)).toBe(-1);
  // The column and the sidebar count the same list.
  await expect(waiting.locator(':is(.kcard,.mcard)')).toHaveCount(order.length);
  expect(total).toBe(order.length);

  // The Manager sees their own item and none of Omar's.
  const other=await browser.newContext(); const managerPage=await other.newPage();
  try {
   await signIn(managerPage,'manager@example.com','/c/rs-learning/approvals');
   const theirs=managerPage.locator('.waiting-list');
   await expect(theirs.locator('.mcard').filter({hasText:`For the Manager ${stamp}`})).toBeVisible();
   await counted(managerPage);
   await expect(theirs.getByText(`Older ${stamp}`)).toHaveCount(0);
   await expect(theirs.getByText(`Newer ${stamp}`)).toHaveCount(0);
   const items=await theirs.locator('.mcard').count();
   expect(Number(rows(`select count(*)::int as n from public.waiting_items where person_id='${manager}' and resolved_at is null and kind not in ('approval','mention')`)[0].n)).toBe(items);
  } finally { await other.close(); }
 } finally {
  query(`update public.waiting_items set resolved_at=now() where resolved_at is null and title like '%${stamp}'`);
  await fake.close();
 }
});

test('Waiting on you lists an item of a new kind, which leaves when acted on, the Agent\'s question is answered in its Conversation, and nothing is sent out',async({page})=>{
 // The Manager: their own Conversation, a question in it, an item of a kind the list has never seen, and an item for
 // someone else that the Manager never sees.
 const manager='20000000-0000-0000-0000-000000000002', omar='20000000-0000-0000-0000-000000000001';
 const stamp=Date.now(), conversation=`62000000-0000-4000-8000-${String(stamp).slice(-12).padStart(12,'0')}`;
 // The Conversation runs on an Agent on the lane's fake Hermes, so the reply is sent as a person sends it.
 const fake=await laneHermes();
 const attachedAgent={id:''};
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  attachedAgent.id=randomUUID();
  // As an Owner's attachment made it: the Company's first Agent is its main one (New card's own Agent is a plain one).
  // On the Company's own profile of the lane's Engine, confirmed, so a message to it is a Turn there (#883, #1511).
  const own=`co-${rs.replaceAll('-','')}`;
  fake.settings.profiles.set(own,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  query(`do $$ begin
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','co-${rs.replaceAll('-','')}',true)
    on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
   insert into public.hermes_agents(id,company_id,name,profile,is_default) select '${attachedAgent.id}','${rs}','Lead ${stamp}','${own}',not exists(select 1 from public.hermes_agents where company_id='${rs}' and is_default);
  end $$;`);
  await page.context().clearCookies();
  await signIn(page,'manager@example.com','/c/rs-learning/approvals');
  // Mail sent by earlier tests (an invite) may already be in the local mailbox; only a change counts.
  const mailCount=async()=>{const mail=await (await page.request.get(inbox)).json(); return Number(mail.total ?? mail.messages?.length ?? 0);};
  const mailBefore=await mailCount();
  query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${conversation}','${rs}','${manager}','${attachedAgent.id}','Lead')`);
  waitOn(manager,`A new kind ${stamp}`,'Seeded by the test');
  waitOn(omar,`For Omar only ${stamp}`);
  // Nothing leaves gtmworks: no mail (there are no webhooks since #341).
  expect(await mailCount()).toBe(mailBefore);
  await page.goto('/c/rs-learning/approvals');
  const waiting=page.locator('.waiting-list');
  const other=waiting.locator('.mcard').filter({hasText:`A new kind ${stamp}`});
  await expect(other).toBeVisible();
  await expect(waiting.getByText(`For Omar only ${stamp}`)).toHaveCount(0);
  await counted(page);
  const count=await waiting.locator(':is(.kcard,.mcard)').count();
  // The item of the new kind opens the Conversation it names; it leaves once what it waited for is done.
  await expect(other).toHaveAttribute('href',/^\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
  query(`update public.waiting_items set resolved_at=now() where title='A new kind ${stamp}'`);
  await page.goto('/c/rs-learning/approvals');
  await expect(other).toHaveCount(0);
  await expect(waiting.locator(':is(.kcard,.mcard)')).toHaveCount(count-1);
  // The Manager's message in their Conversation reaches the Engine as a Turn on its session (#1511).
  await page.goto(`/c/rs-learning/conversations/${conversation}`);
  await page.getByLabel('Message',{exact:true}).fill(`The early price ${stamp}`);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.msg[data-author=person]').filter({hasText:`The early price ${stamp}`})).toBeVisible({timeout:30000});
  await expect.poll(()=>fake.settings.chat.prompts.some((prompt:string)=>prompt.includes(`The early price ${stamp}`))).toBe(true);

  // #138: the Agent asks with the Engine's own clarify tool. This Agent is the main one, so its question is drawn as the
  // reference's chip card (#143): the person presses a chip and the same Turn replies. On the Engine the question is the
  // open Turn's own; it is not an item of Waiting on you (#883). The fake model asks it on `CALL clarify` (#1511).
  const sidebar=page.locator('a[href="/c/rs-learning/approvals"]').first();
  await page.goto(`/c/rs-learning/conversations/${conversation}`);
  await expect(page.locator('.msg[data-author=agent]').filter({hasText:`Reply to: The early price ${stamp}`})).toBeVisible({timeout:30000});
  await page.getByLabel('Message',{exact:true}).fill(`Plan the ads, which angle ${stamp}\nCALL clarify {"question":"Which angle first ${stamp}?","choices":["Graduates","Excel and Odoo"]}\nREPLY Angle chosen ${stamp}`);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.msg[data-author=person]').filter({hasText:`which angle ${stamp}`})).toBeVisible({timeout:30000});
  const card=page.getByRole('group',{name:`Which angle first ${stamp}?`,exact:true});
  await expect(card).toBeVisible({timeout:20000});
  await expect(card.locator('.ask1__opts .chip')).toHaveText(['Graduates','Excel and Odoo']);
  await expect(card).toContainText('or type the answer below');
  // The card is the Agent's turn, and its words are the card's own: no plain bubble repeats the question (#143).
  await expect(page.locator('.msg[data-author=agent] .bubble--agent').filter({hasText:`Which angle first ${stamp}?`}),'the main Agent asks with its card, not plain words').toHaveCount(0);
  await card.getByRole('button',{name:'Excel and Odoo'}).click();
  await expect(page.locator('.msg[data-author=agent]').filter({hasText:`Angle chosen ${stamp}`})).toBeVisible({timeout:20000});
  expect(fake.settings.chat.prompts.filter((prompt:string)=>prompt.includes(`angle ${stamp}`))).toHaveLength(1);
  // The chip's words are the clarify tool's answer on the Conversation's session.
  const stored=String(rows(`select hermes_session_id from public.conversations where id='${conversation}'`)[0].hermes_session_id);
  const answered=fake.settings.sessions.get(stored)!.messages.filter((row:{role:string})=>row.role==='tool').map((row:{content:string})=>JSON.parse(row.content).responses[0].user_response);
  expect(answered).toEqual(['Excel and Odoo']);
  await page.goto('/c/rs-learning/approvals');
  await expect(waiting.getByText(`Which angle first ${stamp}?`)).toHaveCount(0);
  await expect(waiting.locator(':is(.kcard,.mcard)')).toHaveCount(count-1);
  await expect(sidebar).toContainText(String(count-1));
 } finally {
  query(`update public.waiting_items set resolved_at=now() where resolved_at is null and title like '%${stamp}%'`);
  if(attachedAgent.id) query(`delete from public.hermes_agents where id='${attachedAgent.id}'`);
  await fake.close();
 }
});
