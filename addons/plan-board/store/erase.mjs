import { companyLock } from './frame.mjs';
import { dropBoard } from './board-menu.mjs';
import { listDropped } from './copies.mjs';

/**
 * A person's own rows (#2086), keyed on them and theirs alone: what they chose, saved, follow and were told, and the
 * browsers, addresses and calendar links that reach them. What they wrote on shared boards (cards, comments, votes,
 * reactions, a board's members, the activity) is not here: it stays, as core keeps what a deleted account wrote.
 */
export const ownTables=Object.freeze(['person_settings','saved_searches','company_views','focus_blocks','push_subscriptions','email_settings',
 'board_emails','notifications','board_stars','board_views','card_views','calendar_links','list_watchers','board_watchers','card_watchers',
 'join_requests','copy_requests']);

/**
 * A person's own choices (plan_board.person_settings), each with what a person who never chose it has (its column's
 * default), and its time `<column>_at` (#2893): an erasure takes each one made before its request on its own. A new choice
 * is added here with its column, or tests/plan-board-erase-choices.test.mjs fails.
 */
export const choices=Object.freeze([['colour_blind','false'],['shortcuts','true'],['ai_acts','true'],['ai_agent','null'],['layout','null'],
 ['planner_weekends','true'],['templates_dismissed','false']]);

// Erasing a Company's boards (#1628, #1701), once an Administrator asked for its data to be deleted.
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @param {StoreFrame} frame */
export const eraseStore=({pool})=>{
 const store={

  /**
   * Deletes each Company's boards an Administrator asked to delete (#1367, public.addon_erasures): the boards made before
   * the request, so a board made after the Add-on was installed again stays, and marks it erased with how many went.
   * gtmworks only records the request; this role, which owns the boards, deletes them. @returns {Promise<number>} requests done
   *
   * The writes already let through are fenced by a lock, not swept for again (#1628). The gate lets a request through
   * while the Plan board is on, and the request may reach the database only after the Administrator turned it off and
   * this erased the Company: its board, setting or activity would then stay, and come back on a reinstall. A second
   * sweep cannot know when the last such request is done (it may wait on a board's lock, or come through the gate late),
   * so instead every person's transaction (inCompany, fenced) takes the Company's lock shared and asks the database
   * whether the Plan board is still on for the Company, and this takes the same lock alone before it deletes anything:
   * - a transaction that held it first is waited for, and what it wrote is dated (its transaction's time) before it
   *   asked, so before the request: it is deleted with the rest. That holds whatever order the turn-off and the request
   *   commit in, because public.delete_addon_data takes the Company's lock alone too and dates the request only once
   *   it holds it, after every such write is done;
   * - one that takes it after is refused: the Plan board is off, or on again under another turn-on than the one the gate
   *   let the request through under (the gate names it, contract.mjs onSince). A reinstall therefore starts empty, and a
   *   request let through before the turn-off writes nothing in it, however late it comes.
   * Each request is erased in a transaction of its own, under its Company's lock alone: another Company's people wait for
   * nothing, and one Company's long write holds back no other Company's erasure.
   */
  async erase() {
   const {rows}=await pool.query("select id from public.addon_erasures where addon='plan-board' and erased_at is null order by id");
   let done=0;
   for(const {id} of rows) {
    const client=await pool.connect();
    try {
     await client.query('begin');
     const [pending]=(await client.query("select company_id from public.addon_erasures where id=$1 and erased_at is null",[id])).rows;
     if(!pending) { await client.query('rollback'); continue; }
     // The Company's lock, alone (above), before the request's row, in the order public.delete_addon_data takes them, so
     // the two never wait for each other: every write under way is done first, and none starts until this commits.
     await client.query(`select pg_advisory_xact_lock(${companyLock})`,[pending.company_id]);
     // Taken by no other erase meanwhile, and not done yet.
     const [row]=(await client.query("select company_id from public.addon_erasures where id=$1 and erased_at is null for update skip locked",[id])).rows;
     if(!row) { await client.query('rollback'); continue; }
     // The boards' policies let a transaction reach one Company's rows at a time: this request's. A board's lists, Plan
     // cards and activity go with it.
     await client.query("select set_config('plan_board.company',$1::text,true)",[row.company_id]);
     // Their attached files, and the stickers people uploaded before the request (#1375), go with their rows: listed for
     // gtmworks's worker to delete from storage (lib/plan-board-files.mjs) in this transaction. A file attached under way
     // has committed by now: it was written under the Company's lock, taken here alone. The cutoff stays in Postgres, to
     // the microsecond: a JavaScript Date would round it to the millisecond.
     await client.query(`insert into public.plan_board_file_drops(company_id,file) select a.company_id,a.file from plan_board.attachments a
      join plan_board.boards b on b.id=a.board_id join public.addon_erasures e on e.id=$1 and b.company_id=e.company_id and b.made_at<=e.requested_at
      where a.file is not null on conflict do nothing`,[id]);
     // Its cards' description images (#1719) are listed by their rows' own trigger as they go with their boards below
     // (0026_description_files.sql). A board's uploaded background (#1382) goes with it as well.
     await client.query(`insert into public.plan_board_file_drops(company_id,file) select b.company_id,b.background_file from plan_board.boards b
      join public.addon_erasures e on e.id=$1 and b.company_id=e.company_id and b.made_at<=e.requested_at
      where b.background_file is not null on conflict do nothing`,[id]);
     // The files the boards' Agents' comments handed (#1384) go with them.
     await client.query(`insert into public.plan_board_file_drops(company_id,file) select f.company_id,f.file from plan_board.comment_files f
      join plan_board.boards b on b.id=f.board_id join public.addon_erasures e on e.id=$1 and b.company_id=e.company_id and b.made_at<=e.requested_at
      on conflict do nothing`,[id]);
     // Every mention made before the request, its board still here or deleted before (the mentions keep no board of
     // their own to go with); one made after it stays, as its board does.
     await client.query(`delete from public.plan_board_mentions n using public.addon_erasures e
      where e.id=$1 and n.company_id=e.company_id and n.asked_at<=e.requested_at`,[id]);
     // So does every AI act asked before it (#1385), by the same cutoff; its files go with its row (0024_agent_acts.sql).
     await client.query(`delete from public.plan_board_acts n using public.addon_erasures e
      where e.id=$1 and n.company_id=e.company_id and n.asked_at<=e.requested_at`,[id]);
     const gone=await client.query(`delete from plan_board.boards b using public.addon_erasures e
      where e.id=$1 and b.company_id=e.company_id and b.made_at<=e.requested_at`,[id]);
     await client.query(`with gone as (delete from plan_board.sticker_uploads s using public.addon_erasures e
      where e.id=$1 and s.company_id=e.company_id and s.created_at<=e.requested_at returning s.company_id,s.file)
      insert into public.plan_board_file_drops(company_id,file) select company_id,file from gone on conflict do nothing`,[id]);
     // A person's focus time laid before the request goes too, by the same cutoff (#1394); their Drawer is a board, gone above.
     await client.query(`delete from plan_board.focus_blocks f using public.addon_erasures e
      where e.id=$1 and f.company_id=e.company_id and f.created_at<=e.requested_at`,[id]);
     // The people's own choices made before the request go with them, by the same cutoff (#1372); one set after it stays.
     // Each choice keeps its own time (#2893): a row changed after the request keeps only the choices made after it, and
     // every older one goes back to what a person who never chose has, as if it had never been made.
     await client.query(`delete from plan_board.person_settings s using public.addon_erasures e
      where e.id=$1 and s.company_id=e.company_id and s.set_at<=e.requested_at`,[id]);
     await client.query(`update plan_board.person_settings s set ${choices.map(([column,unchosen])=>`${column}=case when s.${column}_at>e.requested_at then s.${column} else ${unchosen} end,
      ${column}_at=case when s.${column}_at>e.requested_at then s.${column}_at end`).join(',')}
      from public.addon_erasures e where e.id=$1 and s.company_id=e.company_id`,[id]);
     // So do the boards people picked for their Company views (#1389), by the same cutoff.
     await client.query(`delete from plan_board.company_views v using public.addon_erasures e
      where e.id=$1 and v.company_id=e.company_id and v.changed_at<=e.requested_at`,[id]);
     // So do the searches people saved (#1865), by the same cutoff.
     await client.query(`delete from plan_board.saved_searches s using public.addon_erasures e
      where e.id=$1 and s.company_id=e.company_id and s.made_at<=e.requested_at`,[id]);
     // So does the feedback people sent from the Automation panel (#2595), by the same cutoff.
     await client.query(`delete from plan_board.automation_feedback f using public.addon_erasures e
      where e.id=$1 and f.company_id=e.company_id and f.made_at<=e.requested_at`,[id]);
     // So do the reports people sent from a board's menu (#2450), by the same cutoff.
     await client.query(`delete from plan_board.abuse_reports r using public.addon_erasures e
      where e.id=$1 and r.company_id=e.company_id and r.made_at<=e.requested_at`,[id]);
     // So does the list of the Company's workspace exports (#2458), by the same cutoff.
     await client.query(`delete from plan_board.workspace_exports x using public.addon_erasures e
      where e.id=$1 and x.company_id=e.company_id and x.made_at<=e.requested_at`,[id]);
     // So do the copy request keys (#1814), by the same cutoff.
     await client.query(`delete from plan_board.copy_requests r using public.addon_erasures e
      where e.id=$1 and r.company_id=e.company_id and r.made_at<=e.requested_at`,[id]);
     // So do the keys a member Agent's make-card and attach named (#3421), by the same cutoff.
     await client.query(`delete from plan_board.agent_requests r using public.addon_erasures e
      where e.id=$1 and r.company_id=e.company_id and r.made_at<=e.requested_at`,[id]);
     // So do its board collections (#1383), by the same cutoff; a board's place in one went with the board, and a
     // person's calendar link to it too.
     await client.query(`delete from plan_board.collections c using public.addon_erasures e
      where e.id=$1 and c.company_id=e.company_id and c.made_at<=e.requested_at`,[id]);
     // So do the browsers people allowed to show their notifications (#1377); a board's notifications went with it.
     await client.query(`delete from plan_board.push_subscriptions s using public.addon_erasures e
      where e.id=$1 and s.company_id=e.company_id and s.made_at<=e.requested_at`,[id]);
     // So do people's email notification choices (#1396); a board's addresses for emailing cards in went with it.
     await client.query(`delete from plan_board.email_settings s using public.addon_erasures e
      where e.id=$1 and s.company_id=e.company_id and s.changed_at<=e.requested_at`,[id]);
     // When no board of the Company is left (one made after the request stays), its place on the list of Companies goes
     // too; a board made later lists it again.
     if(!(await client.query('select 1 from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id where e.id=$1 limit 1',[id])).rowCount) {
      await client.query('delete from plan_board.companies c using public.addon_erasures e where e.id=$1 and c.company_id=e.company_id',[id]);
     }
     await client.query('update public.addon_erasures set erased_at=now(),boards=$2 where id=$1',[id,gone.rowCount??0]);
     await client.query('commit');
     done++;
    } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
    finally { client.release(); }
   }
   return done;
  },

  /**
   * Erases the Plan board rows of each person who deleted their account (#2086, public.addon_person_erasures), in every
   * Company: the rows of `ownTables`, and their Drawer (#1394), a board nobody else reads, with its files listed for
   * gtmworks's worker to delete from storage as a deleted board's are. Everything they wrote on shared boards stays.
   * Each Company is erased in a transaction of its own, under its lock alone, so a write of theirs the gate let through
   * before the deletion is done first; none comes after, as the deletion ended their membership of every Company. The
   * deletes find nothing a second time, so a request stopped half-way is done again whole. @returns {Promise<number>} requests done
   */
  async erasePeople() {
   const {rows}=await pool.query("select id,person_id as person,companies from public.addon_person_erasures where addon='plan-board' and erased_at is null order by id");
   let done=0;
   // Each Company they were ever a Member or Guest of, as recorded when they deleted their account.
   for(const {id,person,companies} of rows) {
    for(const company of companies) await erasedIn(company,person);
    await pool.query('update public.addon_person_erasures set erased_at=now() where id=$1 and erased_at is null',[id]);
    done++;
   }
   return done;
  },
 };

 /** One person's own rows in one Company. @param {string} company @param {string} person */
 async function erasedIn(company,person) {
  const client=await pool.connect();
  try {
   await client.query('begin');
   await client.query(`select pg_advisory_xact_lock(${companyLock})`,[company]);
   await client.query("select set_config('plan_board.company',$1::text,true)",[company]);
   for(const table of ownTables) await client.query(`delete from plan_board.${table} where company_id=$1 and person_id=$2`,[company,person]);
   // Their Drawer, as a board deleted for good goes, its files with it (board-menu.mjs dropBoard).
   const [drawer]=(await client.query('select id from plan_board.boards where company_id=$1 and drawer_of=$2',[company,person])).rows;
   if(drawer) await dropBoard({query:async(text,values)=>(await client.query(text,values)).rows},company,drawer.id);
   // Their sticker uploads no card holds go, their files listed; one placed on a card stays, as what they put there does.
   const unplaced=(await client.query(`delete from plan_board.sticker_uploads u where u.company_id=$1 and u.person_id=$2
    and not exists(select 1 from plan_board.card_stickers s where s.upload=u.id) returning u.file`,[company,person])).rows;
   await listDropped(client,company,unplaced.map(one=>one.file));
   // The AI acts they asked, offered to them alone (#1385): the Run's row first, then the act's, the order every act
   // path locks them in. A Run under way then hands its result to no act; the act's files are listed by its row's
   // trigger as it goes (0024_agent_acts.sql).
   await client.query('delete from public.plan_board_acts where company_id=$1 and person_id=$2',[company,person]);
   await client.query('delete from plan_board.agent_acts where company_id=$1 and person_id=$2',[company,person]);
   await client.query('commit');
  } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
  finally { client.release(); }
 }
 return store;
};
