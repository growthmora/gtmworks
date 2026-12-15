import { test, expect, laneRowsAsync } from './fresh-seed';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dbContainerOf } from './lane.mjs';

// #3420 (spec #3413): the migration that ends the Drawer, the Planner and the split screen, run in the lane's real
// database as the Add-on runs it, its own role with no Company named. The shape it starts from (the Drawer's column,
// Focus time, the saved layout and the Planner's weekends) is put back inside one transaction, which the test rolls back:
// the lane's Add-on already ran the migration when it started.
const migration=readFileSync(resolve('addons/plan-board/migrations/0035_drawer_gone.sql'),'utf8');
const rsLearning='10000000-0000-0000-0000-000000000001';
const withDrawer='3a000000-0000-4000-8000-000000000001', noDrawer='3a000000-0000-4000-8000-000000000002', emptyDrawer='3a000000-0000-4000-8000-000000000003';
const drawer='3a000000-0000-4000-8000-0000000000d1', drawerList='3a000000-0000-4000-8000-0000000000d2';
const openCard='3a000000-0000-4000-8000-0000000000d3', archivedCard='3a000000-0000-4000-8000-0000000000d4';
const emptyOne='3a000000-0000-4000-8000-0000000000e1', theirBoard='3a000000-0000-4000-8000-0000000000b1', theirList='3a000000-0000-4000-8000-0000000000b2';
const theirCard='3a000000-0000-4000-8000-0000000000b3', boardAct='3a000000-0000-4000-8000-0000000000a1';
// A Drawer with no card that waits on a card the main Agent is making from an image (#1385): its list, the act and the image.
const imageDrawer='3a000000-0000-4000-8000-000000000004', imageOne='3a000000-0000-4000-8000-0000000000f1', imageList='3a000000-0000-4000-8000-0000000000f2';
const imageAct='3a000000-0000-4000-8000-0000000000f3', image='3a000000-0000-4000-8000-0000000000f4';

/** A script run through psql in the lane's database; what its queries print, one row a line. */
function psql(script:string) {
 return new Promise<string>((done,failed)=>{
  const run=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-q','-At'],{stdio:['pipe','pipe','pipe']});
  let out='', err='';
  run.stdout.on('data',part=>{ out+=part; });
  run.stderr.on('data',part=>{ err+=part; });
  run.on('close',code=>code===0?done(out.trim()):failed(new Error(err)));
  run.stdin.end(script);
 });
}

test('the migration puts every Drawer card on a board its owner reads, loses nothing else of theirs, and leaves a person with no Drawer as they were (#3420)',async()=>{
 expect(await laneRowsAsync(`select 1 from public.companies where id='${rsLearning}'`)).toHaveLength(1);
 const [after]=(await psql(`begin;
set local role plan_board;
select set_config('plan_board.company','${rsLearning}',true);
-- The shape before: a Drawer names its owner, every Agent's act names a board, Focus time, the saved layout and the
-- Planner's weekends.
alter table plan_board.agent_acts drop constraint agent_acts_board;
alter table plan_board.boards add column drawer_of uuid;
alter table plan_board.boards add constraint boards_drawer_private check (drawer_of is null or visibility='private');
create unique index boards_drawer on plan_board.boards(company_id,drawer_of) where drawer_of is not null;
create table plan_board.focus_blocks(id uuid primary key default gen_random_uuid(),company_id uuid not null,person_id uuid not null,title text,starts_at timestamptz,ends_at timestamptz);
alter table plan_board.person_settings add column layout jsonb, add column layout_at timestamptz,
 add column planner_weekends boolean not null default true, add column planner_weekends_at timestamptz;
-- One person's Drawer holds an open card and an archived one, a mail-in address and their focus time; another's Drawer
-- holds nothing; a third has no Drawer, a board of their own and their choices; a fourth's Drawer holds no card but
-- waits on a card the main Agent makes from an image they gave it, its proposal not yet decided.
insert into plan_board.boards(id,company_id,name,made_by,visibility,drawer_of) values
 ('${drawer}','${rsLearning}','Drawer','${withDrawer}','private','${withDrawer}'),
 ('${emptyOne}','${rsLearning}','Drawer','${emptyDrawer}','private','${emptyDrawer}'),
 ('${imageOne}','${rsLearning}','Drawer','${imageDrawer}','private','${imageDrawer}'),
 ('${theirBoard}','${rsLearning}','Their board','${noDrawer}','private',null);
insert into plan_board.members(company_id,board_id,person_id,role,added_by) values ('${rsLearning}','${theirBoard}','${noDrawer}','admin','${noDrawer}');
insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values
 ('${drawerList}','${rsLearning}','${drawer}','Drawer',1,'${withDrawer}'),('${theirList}','${rsLearning}','${theirBoard}','To do',1,'${noDrawer}'),
 ('${imageList}','${rsLearning}','${imageOne}','Drawer',1,'${imageDrawer}');
insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by,archived_at) values
 ('${openCard}','${rsLearning}','${drawer}','${drawerList}','Call the printer',1,'${withDrawer}',null),
 ('${archivedCard}','${rsLearning}','${drawer}','${drawerList}','Old idea',2,'${withDrawer}',now()),
 ('${theirCard}','${rsLearning}','${theirBoard}','${theirList}','Theirs',1,'${noDrawer}',null);
insert into plan_board.board_emails(company_id,board_id,person_id,token,position) values ('${rsLearning}','${drawer}','${withDrawer}','abcdefghijklmnopqrstuvwx','top');
-- The person with the empty Drawer asked the main Agent for a board (#2451), which was asked on their Drawer.
insert into plan_board.agent_acts(id,company_id,board_id,person_id,act) values ('${boardAct}','${rsLearning}','${emptyOne}','${emptyDrawer}','board');
insert into plan_board.agent_acts(id,company_id,board_id,list_id,person_id,act,image,image_type,image_size,suggestion,suggested_at)
 values ('${imageAct}','${rsLearning}','${imageOne}','${imageList}','${imageDrawer}','card','${image}','image/png',1,'{"name":"From the photo"}',now());
insert into plan_board.focus_blocks(company_id,person_id,title,starts_at,ends_at) values ('${rsLearning}','${withDrawer}','Focus',now(),now()+interval '1 hour');
insert into plan_board.person_settings(company_id,person_id,colour_blind,shortcuts,layout,planner_weekends) values
 ('${rsLearning}','${withDrawer}',true,false,'{"open":["drawer","board"]}',false),('${rsLearning}','${noDrawer}',true,true,null,true);
-- The Add-on runs its migrations with no Company named.
select set_config('plan_board.company','',true);
${migration}
reset role;
select json_build_object(
 'boards',(select json_agg(json_build_object('id',b.id,'name',b.name,'visibility',b.visibility,'closed',b.closed_at is not null) order by b.id) from plan_board.boards b where b.id in ('${drawer}','${emptyOne}','${theirBoard}','${imageOne}')),
 'members',(select json_agg(json_build_object('board',m.board_id,'person',m.person_id,'role',m.role) order by m.board_id,m.person_id) from plan_board.members m where m.board_id in ('${drawer}','${emptyOne}','${theirBoard}','${imageOne}')),
 'cards',(select json_agg(json_build_object('id',c.id,'board',c.board_id,'list',c.list_id,'archived',c.archived_at is not null) order by c.id) from plan_board.cards c where c.id in ('${openCard}','${archivedCard}','${theirCard}')),
 'acts',(select json_agg(json_build_object('id',x.id,'board',x.board_id,'list',x.list_id,'person',x.person_id,'image',x.image) order by x.id) from plan_board.agent_acts x where x.id in ('${boardAct}','${imageAct}')),
 'drops',(select count(*) from public.plan_board_file_drops where file='${image}'),
 'emails',(select count(*) from plan_board.board_emails where board_id in ('${drawer}','${emptyOne}')),
 'settings',(select json_agg(json_build_object('person',s.person_id,'colourBlind',s.colour_blind,'shortcuts',s.shortcuts) order by s.person_id) from plan_board.person_settings s where s.person_id in ('${withDrawer}','${noDrawer}')),
 'gone',(select json_build_object(
  'drawer',not exists(select 1 from information_schema.columns where table_schema='plan_board' and table_name='boards' and column_name='drawer_of'),
  'focus',to_regclass('plan_board.focus_blocks') is null,
  'layout',not exists(select 1 from information_schema.columns where table_schema='plan_board' and table_name='person_settings' and column_name in ('layout','layout_at','planner_weekends','planner_weekends_at')))));
rollback;
`)).split('\n').filter(Boolean).slice(-1).map(line=>JSON.parse(line));
 // The Drawer that held cards is its owner's board "From my Drawer", private, with its owner its Admin: both its cards,
 // the archived one too, are on it, in their own list. The empty Drawer is gone, with nothing of anyone's on it.
 expect(after.boards).toEqual([
  {id:theirBoard,name:'Their board',visibility:'private',closed:false},
  {id:drawer,name:'From my Drawer',visibility:'private',closed:false},
  {id:imageOne,name:'From my Drawer',visibility:'private',closed:false},
 ]);
 expect(after.members).toEqual([
  {board:theirBoard,person:noDrawer,role:'admin'},
  {board:drawer,person:withDrawer,role:'admin'},
  {board:imageOne,person:imageDrawer,role:'admin'},
 ]);
 expect(after.cards).toEqual([
  {id:theirCard,board:theirBoard,list:theirList,archived:false},
  {id:openCard,board:drawer,list:drawerList,archived:false},
  {id:archivedCard,board:drawer,list:drawerList,archived:true},
 ].sort((one,other)=>one.id.localeCompare(other.id)));
 // A board the main Agent was asked for on the Drawer that went keeps its proposal, naming no board. A Drawer that waits
 // on a card made from an image stays, as "From my Drawer", so the proposal and its image are the person's to decide.
 expect(after.acts).toEqual([
  {id:boardAct,board:null,list:null,person:emptyDrawer,image:null},
  {id:imageAct,board:imageOne,list:imageList,person:imageDrawer,image},
 ]);
 expect(after.drops).toBe(0);
 // The address that mailed into the Drawer ends; each person keeps every choice they made.
 expect(after.emails).toBe(0);
 expect(after.settings).toEqual([
  {person:withDrawer,colourBlind:true,shortcuts:false},
  {person:noDrawer,colourBlind:true,shortcuts:true},
 ]);
 expect(after.gone).toEqual({drawer:true,focus:true,layout:true});
});
