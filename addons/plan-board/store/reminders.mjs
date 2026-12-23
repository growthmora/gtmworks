import { idOf, memberReads, notFound, readBoard, readsBoardOf } from './access.mjs';
import { notifyReminded } from './notifications.mjs';
import { iso } from './rows.mjs';

// A Plan card's reminders (#1372, #1701): the ones that came due recorded by the Add-on's own pass, and read back for a card.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** How long before an item's due date its reminder comes (#1374): a day, as the dates popover offers a card. */
const itemReminder=1440;
/** A closed board's dates and a card template's are no dates of the work's (#4252), as a board's rules, reports and calendar link have it. */
const ofTheWork='b.closed_at is null and not c.template';

/** @param {StoreFrame} frame */
export const remindersStore=({inCompany,pool})=>({

  /**
   * The reminders that came due (#1372), for each Company the Plan board is on for (#1798), in transactions that name
   * it: a card with a due date not done, whose reminder's time has come, gets one reminder for that due date (and another once its reminder is set nearer to it, store/cards.mjs changeDates, #4192), for its members who read its board, and then those who watch it (#1376). It reaches
   * them as a notification (#1377), made in the transaction that records it. A due date more than a day gone
   * (a reminder set on an old card, or an Add-on stopped for longer) is not reminded of: a reminder is for what is still
   * to be done soon, and a day late it is noise. A checklist item's reminders are recorded in a transaction of their own
   * (#1663). A transaction that fails is written to the log; the Company's other one and the next Companies are still
   * visited. It is the Add-on's own work, not a person's, so it is not fenced (erase): it records only what the cards
   * already there say, and a card erased takes its reminders with it. @returns {Promise<number>} reminders recorded
   */
  async remind() {
   // A Company the Plan board is off for makes nothing: its reminder would reach nobody who may open the board (#1798).
   // Each transaction asks again at its insert, so one turned off after this read records nothing either.
   const companies=(await pool.query('select c.company_id from plan_board.companies c where public.plan_board_on(c.company_id,null)')).rows.map(row=>row.company_id);
   let recorded=0;
   for(const company of companies) {
    // A card's members who read its board (#1663, memberReads): one taken off a private board, or a board made private,
    // keeps their place on the card but is not reminded of it.
    const cardMembers=`coalesce((select array_agg(m.person_id order by m.added_at,m.person_id) from plan_board.card_members m
     where m.card_id=c.id and ${memberReads('c')}),'{}')`;
    try { recorded+=await inCompany({company},async db=>(await db.query(`insert into plan_board.reminders(company_id,board_id,card_id,due_at,reminder,people,watchers)
     select c.company_id,c.board_id,c.id,c.due_at,c.reminder,${cardMembers},
      -- Then those who watch it and are not its members (#1376), kept apart: who watches is each person's own.
      coalesce((select array_agg(w.person_id order by w.watched_at,w.person_id) from plan_board.card_watchers w where w.card_id=c.id
       -- A watcher who no longer reads the board (it went private, or they left it or the Company) is not reminded.
       and exists(select 1 from plan_board.people p where p.company_id=c.company_id and p.person_id=w.person_id and ${readsBoardOf('c.board_id')})
       and not exists(select 1 from plan_board.card_members m where m.card_id=c.id and m.person_id=w.person_id)),'{}')
     from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
     where c.company_id=$1 and ${ofTheWork} and public.plan_board_on($1::uuid,null) and c.reminder is not null and not c.complete and c.archived_at is null and l.archived_at is null
      and c.due_at<=now()+c.reminder*interval '1 minute' and c.due_at>now()-interval '1 day'
     on conflict (card_id,due_at) do nothing returning board_id as board,card_id as card,due_at as due,people||watchers as people`,[company]).then(async rows=>{
      await notifyReminded(db,company,rows);
      return rows.length;
     })),{fenced:false}); }
    catch(error) { console.error(`Recording reminders failed for a Company: ${/** @type {Error} */(error).message}`); }
    // A checklist item's due date (#1374), not ticked, a day before, in its own transaction (#1663): one that fails does
    // not take the cards' reminders with it. It goes to the item's member while they read the board, and otherwise to
    // the card's members, as an item with no member's does.
    const itemMember=`exists(select 1 from plan_board.people p where p.company_id=i.company_id and p.person_id=i.person_id and ${readsBoardOf('i.board_id')})`;
    try { recorded+=await inCompany({company},async db=>(await db.query(`insert into plan_board.item_reminders(company_id,board_id,card_id,item_id,due_at,reminder,people)
     select i.company_id,i.board_id,c.id,i.id,i.due_at,$2::int,case when ${itemMember} then array[i.person_id] else ${cardMembers} end
     from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id join plan_board.cards c on c.id=k.card_id join plan_board.lists l on l.id=c.list_id
      join plan_board.boards b on b.id=c.board_id
     where i.company_id=$1 and ${ofTheWork} and public.plan_board_on($1::uuid,null) and i.due_at is not null and not i.checked and not c.complete and c.archived_at is null and l.archived_at is null
      and i.due_at<=now()+$2::int*interval '1 minute' and i.due_at>now()-interval '1 day'
     on conflict (item_id,due_at) do nothing returning board_id as board,card_id as card,item_id as item,due_at as due,people`,[company,itemReminder]).then(async rows=>{
      await notifyReminded(db,company,rows);
      return rows.length;
     })),{fenced:false}); }
    catch(error) { console.error(`Recording checklist item reminders failed for a Company: ${/** @type {Error} */(error).message}`); }
   }
   return recorded;
  },
  /**
   * A card's recorded reminders, its own and its checklist items' (`item`), newest first: the card, who reads its board
   * and its reminders from one view of the database. @param {Asker} by @param {string} cardId
   */
  reminders:(by,cardId)=>inCompany(by,async db=>{
   const [card]=await db.query('select board_id as board from plan_board.cards where id=$1 and company_id=$2',[idOf(cardId),by.company]);
   if(!card) throw notFound();
   // Read by whoever reads the board (#1370).
   await readBoard(db,by,card.board);
   // Those it reached by watching the card are each their own: a reader is shown themselves among them, no one else (#1376).
   return (await db.query(`select null::uuid as item,due_at as "due",reminder,
     people||case when $2::uuid=any(watchers) then array[$2::uuid] else '{}' end as people,at from plan_board.reminders where card_id=$1
    union all select item_id,due_at,reminder,people,at from plan_board.item_reminders where card_id=$1
    order by at desc`,[idOf(cardId),by.person||null])).map(row=>({...row,due:iso(row.due),at:iso(row.at)}));
  // The card, its board's access and its reminders on one snapshot (#1663): a card moved to a board the asker does not
  // read after the check is not read on the one it left.
  },{snapshot:true}),
});
