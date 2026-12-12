import { uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { notFound, readsBoardOf } from './access.mjs';
import { dateOf, iso, nameOf } from './rows.mjs';

// A person's Planner (#1394, spec #1365 story 84; GLOSSARY.md: Planner / الأجندة): their own dated work over a stretch
// of time, as their page asks for it (a day of their own time zone), and their focus time in it.
// - Their dated Plan cards: the cards they are a member of, and their Drawer's, due in it, on the boards they read that
//   are open. Their dated checklist items: the items given to them, and those given to nobody on their Drawer's cards, due in it.
// - Focus time: blocks of their own time, each for one Plan card, one checklist item or under a title of its own, theirs
//   alone (migrations/0016_drawer_planner.sql). A block names a card or an item only while its owner reads its board.
// - Plan my day: a focus block laid for each card not complete and each item not ticked due that day that has none yet,
//   in the order they are due, one after another from the time asked (the start of the working day, or now), each in the
//   first free stretch, never over a block already there, and none past the day's end.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The longest stretch the Planner reads at once: its three weeks of days ahead (#2597), and a day more for a change of the clocks. */
const longestStretch=22*24*60*60*1000;
/** The longest stretch Plan my day lays blocks in: still a week and a day, as before the days ahead (#2597); only reading grew. */
export const longestPlan=8*24*60*60*1000;
/** How long a focus block Plan my day lays is: half an hour. */
const planned=30*60*1000;
/** Whether the person reads the board the SQL `board` names, as plan_board.people $1 (Company) and $2 (person). @param {string} board */
const reads=board=>`exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)})`;

/**
 * A stretch of time the page asks for: from and to, ISO instants, `to` after `from` and at most `longest` on (three weeks
 * and a day for a read). @param {Record<string,unknown>} asked @param {number} [longest]
 */
export function stretchOf(asked,longest=longestStretch) {
 const from=dateOf(asked.from??'','stretchInvalid'), to=dateOf(asked.to??'','stretchInvalid');
 if(!from||!to||to<=from||to.getTime()-from.getTime()>longest) throw new Refused(400,'stretchInvalid');
 return {from,to};
}

/** Who may have a Planner: anyone signed in with a standing in the Company. @param {Asker} by */
const person=by=>{ if(!by.person||by.role==='visitor') throw notFound(); return by.person; };

/** The person's dated cards, dated items and focus blocks in the stretch. @param {Connection} db @param {Asker} by @param {{from:Date,to:Date}} stretch */
async function plannerOf(db,by,{from,to}) {
 const values=[by.company,person(by),from,to];
 const cards=await db.query(`select c.id,c.name,c.start_at as start,c.due_at as due,c.complete,b.id as board,b.name as "boardName",l.name as "listName",b.drawer_of is not null as drawer
  from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
  where c.company_id=$1 and c.archived_at is null and l.archived_at is null and b.closed_at is null and c.due_at>=$3 and c.due_at<$4
  and (b.drawer_of=$2 or exists(select 1 from plan_board.card_members m where m.card_id=c.id and m.person_id=$2)) and ${reads('c.board_id')}
  order by c.due_at,c.name,c.id`,values);
 const items=await db.query(`select i.id,i.name,i.due_at as due,i.checked,c.id as card,c.name as "cardName",b.id as board,b.name as "boardName",l.name as "listName",b.drawer_of is not null as drawer
  from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id join plan_board.cards c on c.id=k.card_id
  join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
  where i.company_id=$1 and (i.person_id=$2 or (i.person_id is null and b.drawer_of=$2)) and c.archived_at is null and l.archived_at is null and b.closed_at is null and i.due_at>=$3 and i.due_at<$4 and ${reads('c.board_id')}
  order by i.due_at,i.name,i.id`,values);
 const blocks=await db.query(`select f.id,f.title,f.starts_at as start,f.ends_at as "end",
  case when c.id is not null and ${reads('c.board_id')} then json_build_object('id',c.id,'name',c.name) end as card,
  case when i.id is not null and ${reads('c.board_id')} then json_build_object('id',i.id,'name',i.name) end as item
  from plan_board.focus_blocks f left join plan_board.checklist_items i on i.id=f.item_id left join plan_board.checklists k on k.id=i.checklist_id
  left join plan_board.cards c on c.id=coalesce(f.card_id,k.card_id)
  where f.company_id=$1 and f.person_id=$2 and f.starts_at<$4 and f.ends_at>$3 order by f.starts_at,f.ends_at,f.id`,values);
 return {from:iso(from),to:iso(to),
  cards:cards.map(card=>({...card,start:iso(card.start),due:iso(card.due)})),
  items:items.map(item=>({...item,due:iso(item.due)})),
  blocks:blocks.map(blockOf)};
}
/** A focus block as the page reads it. @param {any} row */
const blockOf=row=>({id:row.id,title:row.title,start:iso(row.start),end:iso(row.end),card:row.card,item:row.item});
/** One person's focus blocks are laid one at a time, so two Plan my days at once lay no block twice. @param {Connection} db @param {Asker} by */
const blocksLock=(db,by)=>db.query("select pg_advisory_xact_lock(hashtext('plan_board.focus'),hashtext($1))",[by.person]);

/** The Planner's settings (#2598) as the page reads them, from their columns. @param {any} [row] */
const settingsOf=row=>({weekends:row?.weekends!==false,bannerDismissed:row?.dismissed===true});

/** @param {StoreFrame} frame */
export const plannerStore=({inCompany})=>({
  /** The person's Planner over a stretch of time. @param {Asker} by @param {Record<string,unknown>} asked `from` and `to` */
  planner:(by,asked)=>inCompany(by,db=>plannerOf(db,by,stretchOf(asked)),{snapshot:true}),

  /** The person's own Planner settings (#2598): whether its days ahead show the weekends, and whether they put the calendar banner away. @param {Asker} by */
  plannerSettings:by=>inCompany(by,async db=>{
   const [row]=await db.query('select planner_weekends as weekends,planner_banner_dismissed as dismissed from plan_board.person_settings where company_id=$1 and person_id=$2',[by.company,person(by)]);
   return settingsOf(row);
  },{snapshot:true}),
  /**
   * One or both of the Planner's settings changed (#2598), kept with the person's other choices: `weekends` and
   * `bannerDismissed`, each a boolean. Theirs alone, so a Viewer and a Guest keep theirs too. @param {Asker} by @param {Record<string,unknown>} body
   */
  changePlannerSettings:(by,body)=>inCompany(by,async db=>{
   const me=person(by);
   const asked=Object.keys(body??{});
   if(!asked.length||asked.some(key=>!['weekends','bannerDismissed'].includes(key)||typeof body[key]!=='boolean')) throw new Refused(400,'plannerSettingsInvalid');
   const weekends=typeof body.weekends==='boolean'?body.weekends:null, dismissed=typeof body.bannerDismissed==='boolean'?body.bannerDismissed:null;
   const [row]=await db.query(`insert into plan_board.person_settings(company_id,person_id,planner_weekends,planner_banner_dismissed) values ($1,$2,coalesce($3,true),coalesce($4,false))
    on conflict (company_id,person_id) do update set planner_weekends=coalesce($3,plan_board.person_settings.planner_weekends),
     planner_banner_dismissed=coalesce($4,plan_board.person_settings.planner_banner_dismissed),set_at=now()
    returning planner_weekends as weekends,planner_banner_dismissed as dismissed`,[by.company,me,weekends,dismissed]);
   return settingsOf(row);
  }),

  /**
   * A focus block of the person's own time, from `start` to `end` (at most a day), for one Plan card (`card`), one checklist
   * item (`item`) or under a title of its own (`title`): one of the three. A card or an item is one of a board they read.
   * @param {Asker} by @param {Record<string,unknown>} body
   */
  addFocus:(by,body)=>inCompany(by,async db=>{
   person(by);
   const start=dateOf(body.start??'','focusInvalid'), end=dateOf(body.end??'','focusInvalid');
   if(!start||!end||end<=start||end.getTime()-start.getTime()>24*60*60*1000) throw new Refused(400,'focusInvalid');
   const named=['card','item','title'].filter(field=>body[field]!==undefined&&body[field]!==null);
   if(named.length!==1) throw new Refused(400,'focusInvalid');
   let card=null, item=null, title=null;
   if(body.title!==undefined&&body.title!==null) title=nameOf(body.title,200);
   else {
    const forCard=body.card!==undefined&&body.card!==null;
    const id=forCard?body.card:body.item;
    if(typeof id!=='string'||!uuid.test(id)) throw new Refused(400,'focusInvalid');
    const [found]=forCard
     ?await db.query(`select c.id as card,null as item from plan_board.cards c where c.id=$3 and c.company_id=$1 and c.archived_at is null and ${reads('c.board_id')}`,[by.company,by.person,id.toLowerCase()])
     :await db.query(`select c.id as "itemCard",i.id as item from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id join plan_board.cards c on c.id=k.card_id
       where i.id=$3 and i.company_id=$1 and c.archived_at is null and ${reads('c.board_id')}`,[by.company,by.person,id.toLowerCase()]);
    if(!found) throw new Refused(400,'focusInvalid');
    ({card=null,item}=found);
   }
   await blocksLock(db,by);
   const [made]=await db.query(`insert into plan_board.focus_blocks(company_id,person_id,card_id,item_id,title,starts_at,ends_at) values($1,$2,$3,$4,$5,$6,$7)
    returning id,starts_at as start,ends_at as "end",title`,[by.company,by.person,card,item,title,start,end]);
   // Named as the Planner names it: a card or an item only while the person reads its board.
   const [names]=await db.query(`select (select json_build_object('id',c.id,'name',c.name) from plan_board.cards c where c.id=coalesce($3::uuid,(select k.card_id from plan_board.checklist_items i
     join plan_board.checklists k on k.id=i.checklist_id where i.id=$4::uuid)) and ${reads('c.board_id')}) as card,
    (select json_build_object('id',i.id,'name',i.name) from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id join plan_board.cards c on c.id=k.card_id
     where i.id=$4::uuid and ${reads('c.board_id')}) as item`,[by.company,by.person,card,item]);
   return blockOf({...made,...names});
  }),

  /** A focus block of the person's taken off their Planner. @param {Asker} by @param {string} id */
  removeFocus:(by,id)=>inCompany(by,async db=>{
   person(by);
   if(!uuid.test(id)) throw notFound();
   const gone=await db.query('delete from plan_board.focus_blocks where id=$1 and company_id=$2 and person_id=$3 returning id',[id.toLowerCase(),by.company,by.person]);
   if(!gone.length) throw notFound();
   return {removed:gone[0].id};
  }),

  /**
   * Plan my day: a half-hour focus block laid for each card not complete and each item not ticked due in the day (`from`
   * to `to`) that has no block yet, one after another from `start`, each in the first free stretch and none past the day's
   * end. Answers the day's Planner, with how many were laid (`laid`).
   * @param {Asker} by @param {Record<string,unknown>} body `from`, `to` and `start`
   */
  planDay:(by,body)=>inCompany(by,async db=>{
   person(by);
   const day=stretchOf(body,longestPlan);
   const start=dateOf(body.start??'','startInvalid');
   if(!start||start<day.from||start>=day.to) throw new Refused(400,'startInvalid');
   await blocksLock(db,by);
   const read=await plannerOf(db,by,day);
   const taken=(await db.query('select card_id as card,item_id as item,starts_at as start,ends_at as "end" from plan_board.focus_blocks where company_id=$1 and person_id=$2 and starts_at<$4 and ends_at>$3',
    [by.company,by.person,day.from,day.to])).map(row=>({card:row.card,item:row.item,start:row.start.getTime(),end:row.end.getTime()}));
   const has=(/** @type {string|null} */ card,/** @type {string|null} */ item)=>taken.some(block=>item?block.item===item:block.card===card&&!block.item);
   const due=[...read.cards.filter(card=>!card.complete&&!has(card.id,null)).map(card=>({due:/** @type {string} */(card.due),card:card.id,item:null})),
    ...read.items.filter(item=>!item.checked&&!has(item.card,item.id)).map(item=>({due:/** @type {string} */(item.due),card:item.card,item:item.id}))]
    .sort((a,b)=>a.due.localeCompare(b.due));
   let at=start.getTime(), laid=0;
   for(const thing of due) {
    // The first half hour from `at` that no block already there overlaps.
    for(let moved=true;moved;) {
     moved=false;
     for(const block of taken) if(block.start<at+planned&&block.end>at) { at=block.end; moved=true; }
    }
    if(at+planned>day.to.getTime()) break;
    await db.query('insert into plan_board.focus_blocks(company_id,person_id,card_id,item_id,starts_at,ends_at) values($1,$2,$3,$4,$5,$6)',
     [by.company,by.person,thing.item?null:thing.card,thing.item,new Date(at),new Date(at+planned)]);
    taken.push({card:thing.item?null:thing.card,item:thing.item,start:at,end:at+planned});
    at+=planned;
    laid++;
   }
   return {...await plannerOf(db,by,day),laid};
  }),
});
