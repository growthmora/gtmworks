// Takes away what setup.mjs and the walk made (everything "Hl").
import { sql, door, cid, layla, jonah, maya } from './lib.mjs';
const cards=`(select id from plan_board.cards where company_id='${cid}' and name like 'Hl%')`;
const hlBoard=`(select id from plan_board.boards where company_id='${cid}' and name like 'Hl%')`;
sql(`set session_replication_role=replica;
insert into public.member_agent_access(company_id,person_id,agent_id) values ('${cid}','${jonah}','c0a1eaf0-0000-4000-8000-000000000104') on conflict do nothing;
delete from plan_board.notifications where card_id in ${cards};
delete from plan_board.activity where card_id in ${cards};
delete from plan_board.comment_requests where card_id in ${cards};
delete from plan_board.comments where card_id in ${cards};
delete from plan_board.card_members where card_id in ${cards};
delete from plan_board.card_watchers where card_id in ${cards};
delete from plan_board.card_views where card_id in ${cards};
delete from public.plan_board_mentions where card_id in ${cards};
delete from plan_board.cards where id in ${cards};
delete from plan_board.notifications where board_id in ${hlBoard};
delete from plan_board.activity where board_id in ${hlBoard};
delete from plan_board.members where board_id in ${hlBoard};
delete from plan_board.board_views where board_id in ${hlBoard};
delete from plan_board.lists where board_id in ${hlBoard};
delete from plan_board.boards where id in ${hlBoard};
delete from public.company_log where company_id='${cid}' and (details::text like '%Hl %' or details::text like '%"Hl%');`);
const tasks=await door(`const k=fake.settings.kanban; const gone=k.tasks.filter(t=>t.title.startsWith('Hl ')).map(t=>t.id); for(let i=k.tasks.length-1;i>=0;i--) if(k.tasks[i].title.startsWith('Hl ')) k.tasks.splice(i,1);
for(const [p,list] of fake.settings.cron) for(let i=list.length-1;i>=0;i--) if(String(list[i].name).startsWith('Hl ')) list.splice(i,1);
let dropped=0; const chats=[]; for(const [id,s] of fake.settings.sessions) { if(!Array.isArray(s.messages)) continue; const has=s.messages.findIndex(m=>String(m.content).includes('Hl ')); if(has<0) continue; if(has===0) chats.push(id); dropped+=s.messages.length-has; s.messages.splice(has); }
return {gone,dropped,chats};`);
if(tasks.gone.length) sql(`delete from public.kanban_cards where company_id='${cid}' and task_id in (${tasks.gone.map(id=>`'${id}'`).join(',')})`);
const named=(process.env.CHATS??'').split(',').filter(Boolean);
const ids=sql(`select id from public.conversations where company_id='${cid}' and (hermes_session_id = any(string_to_array('${tasks.chats.join(',')}',',')) or id::text = any(string_to_array('${named.join(',')}',',')))`).split('\n').filter(Boolean);
if(ids.length) { const list=ids.map(id=>`'${id}'`).join(',');
 const tables=sql(`select table_name from information_schema.columns where table_schema='public' and column_name='conversation_id' and table_name<>'conversations'`).split('\n');
 sql(`set session_replication_role=replica; ${tables.map(t=>`delete from public.${t} where conversation_id in (${list});`).join('')} delete from public.conversations where id in (${list});`); }
console.log('removed',JSON.stringify(tasks),'chats',ids.length);
