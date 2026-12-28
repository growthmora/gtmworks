// two cards of my own at the head of "Ideas" on the year's board of 420, each with a checklist; put back as new on every call
import { sql } from './setup.mjs';
const [company,maya]=sql(`select c.id,p.id from public.companies c, public.people p where c.slug='copperleaf-coffee' and p.name='Maya Chen'`).trim().split('|');
export const board=sql(`select id from plan_board.boards where company_id='${company}' and name='Content calendar'`).trim();
export function cards() {
 const list=sql(`select id from plan_board.lists where board_id='${board}' and name='Ideas'`).trim();
 const id=n=>`4877c000-0000-4000-8000-00000000000${n}`, cl=n=>`4877c100-0000-4000-8000-00000000000${n}`;
 const head=Number(sql(`select coalesce(min(position),1e9) from plan_board.cards where list_id='${list}' and id not in ('${id(1)}','${id(2)}')`).trim());
 let text=`begin; set local session_replication_role=replica; delete from plan_board.checklist_items where checklist_id in ('${cl(1)}','${cl(2)}'); delete from plan_board.checklists where id in ('${cl(1)}','${cl(2)}'); delete from plan_board.cards where id in ('${id(1)}','${id(2)}');\n`;
 for(const n of [1,2]) {
  const name=n===1?'Hw window cards for January':'Hw price card for the counter', number=900000+n;
  text+=`insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by,created_at,complete,description,number) values ('${id(n)}','${company}','${board}','${list}','${name}',${head*n/3},'${maya}',now(),false,'Hw: what goes on the card, and when it is put up.',${number});\n`;
  text+=`insert into plan_board.checklists(id,company_id,board_id,card_id,name,position,created_by,created_at) values ('${cl(n)}','${company}','${board}','${id(n)}','Before it goes out',1000000,'${maya}',now());\n`;
  for(const [at,step] of ['Draft','Photo','Check','Print'].entries()) text+=`insert into plan_board.checklist_items(id,company_id,board_id,checklist_id,name,position,checked,created_by,created_at) values (gen_random_uuid(),'${company}','${board}','${cl(n)}','${step}',${(at+1)*1e6},false,'${maya}',now());\n`;
 }
 sql(text+'commit;','supabase_admin');
 return {list,first:id(1),second:id(2)};
}
