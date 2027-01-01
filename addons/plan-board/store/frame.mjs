import pg from 'pg';
import { notFound } from './access.mjs';

// The store's frame (#1367, #1369, #1628, #1701): its pool of connections to gtmworks's database, who watches each board,
// and the transaction in a Company that every read and write runs in, which sends each change once it has committed, in
// the order the board's changes were made. The kinds every area writes with are declared here.
/** @typedef {ReturnType<typeof storeFrame>} StoreFrame */
/**
 * A Company's lock, which a person's transaction takes shared and erase takes alone (#1628): the key of the advisory lock
 * on the Company the query's first value names. public.delete_addon_data takes the same key alone too, written the same
 * way (supabase/migrations/20270617016280_plan_board_on.sql).
 */
export const companyLock="hashtextextended('plan_board company '||$1::uuid::text,0)";

/**
 * Who is asking and where: the gate's person, Company and Role there (contract.mjs), and the open page the change came
 * from, if it named one, so that page knows its own changes when they come back on its socket, and the turn-on of the
 * Plan board the gate let the request through under (`onSince`, #1628; none for a visitor). A visitor, who came by a
 * public board's address and is no Member of the Company, has no person and the Role `visitor`.
 * An Agent mentioned on a Plan card acts for the person who mentioned it (#1384): `agent` and `mention` name it and the
 * mention its Run answers. A rule (#1392) runs as the person who made it: `rule` names it, and the changes it makes.
 * A member Agent (#3421, role `agent`) is its own person: `person` and `agent` are its id; `session` the Engine session its
 * tool runs in, and `inRuleRun` whether that is the Run a rule's "mention an Agent" started (store/activity.mjs inRuleRun);
 * `companyAiOff`, the Company's AI turned off by its Administrator (#3704): no AI act is asked. `mentionedBy`, in a mention's Run on its own board, the Member who mentioned it. `asks`, the one Agent the mention of a rule an Agent made asks (#5563). `asksNoAgent`, a rule's run in a Run its
 * "mention an Agent" started (store/rule-runs.mjs): a comment it writes asks no Agent. `unasked`, a rule's run no person pressed a button for (#5938).
 * @typedef {{person:string,company:string,role:string,page?:string,onSince?:string|null,agent?:string|null,mention?:string|null,rule?:string|null,acted?:string|null,act?:string|null,session?:string|null,inRuleRun?:boolean,mentionedBy?:string|null,asksNoAgent?:boolean,unasked?:boolean,asks?:string,companyAiOff?:boolean,importHosts?:string[]}} Asker
 */
/**
 * One change as it is sent to everyone on its board: its activity entry, the page it came from, and, when the store
 * spread the change's neighbours out again, where each of them stands now.
 * @typedef {{entry:Entry,page:string|null,spreadOut?:Array<{id:string,position:number}>}} Change
 */
/**
 * Who watches a board: handed each change once it is committed, told when one may have been missed (a commit whose
 * answer was lost), and told when a card a mirror on the board shows was changed (#1379).
 * @typedef {{change:(change:Change)=>void,lost:()=>void,mirror?:()=>void}} Watcher
 */
/** An activity entry, as the board's activity reads it. @typedef {{id:number,kind:string,at:string,list:string|null,card:string|null,before:unknown,after:unknown,person:{id:string,name:string|null},agent?:{id:string,name:string|null,colour:string|null}|null,rule?:{id:string,name:string|null}|null,board:string}} Entry */
/**
 * A transaction's place in the line of a board's changes, taken when it locks the board: its changes are sent once it
 * has committed and every transaction that locked the board before it is done. @typedef {{changes:Change[],done:boolean}} Turn
 */
/**
 * A notification as its person's bell reads it (#1377, store/notifications.mjs), with the Company and person it is for.
 * @typedef {{id:number,kind:string,at:string,read:boolean,board:{id:string,name:string},card:{id:string,name:string|null,number:number}|null,actor:{id:string,name:string|null,agent?:true,colour?:string|null,for?:string|null}|null,about:Record<string,unknown>,company:string,person:string}} Note
 */
/**
 * A connection inside a transaction: its rows for a query, the changes it made, sent once it has committed, its turn
 * on each board it locked, the boards with a mirror of a card it changed (#1379), and the notifications it made, sent to
 * their people once it has committed (#1377); and whether the install sends email (#1396), so a notification made is
 * marked to be sent by email to whoever asked for it; and the Add-on's words, for what is kept by a word's name (#5838).
 * @typedef {{query:(text:string,values?:unknown[])=>Promise<any[]>,changes:Change[],turns:Map<string,Turn>,took:(board:string)=>void,gaveBack:(board:string)=>void,mirrors:Set<string>,notes:Note[],mailing:boolean,words:Words}} Connection
 */

/**
 * Sends one email to a person (#1396, ../mail-out.mjs mailer).
 * @typedef {(to:string,mail:{subject:string,text:string})=>Promise<void>} Mail
 */
/**
 * The Add-on's words (../pages.mjs wordsOf), which a report a rule makes is written in (#1393).
 * @typedef {()=>(name:string,...values:string[])=>string} Words
 */

/**
 * The store's frame: its pool of connections, who watches each board, who is told of each person's notifications, and
 * its transaction in a Company. @param {string} url the Add-on role's connection (PLAN_BOARD_DATABASE_URL)
 * @param {{mail?:Mail|null,words?:Words}} [options] `mail` sends one email, while the install sends email (#1396, ../smtp.mjs mailSettings);
 * `words` are the Add-on's words, handed in by its program (server.mjs) so the store reads no catalogue of its own: a
 * store made without them makes no report.
 */
export function storeFrame(url,{mail=null,words=()=>{ throw new Error('This store was made without the Add-on\'s words.'); }}={}) {
 const mailing=Boolean(mail);
 // The activity's ids are bigints, which are numbers the page pages by: well within a double.
 const pool=new pg.Pool({connectionString:url,max:5,types:{getTypeParser:(oid,format)=>oid===20?Number:pg.types.getTypeParser(oid,format)}});
 pool.on('error',()=>{});
 /** Who watches each board's changes, by the board's id. @type {Map<string,Set<Watcher>>} */
 const watchers=new Map();
 /** A committed change, handed to everyone watching its board. @param {Change} change */
 const broadcast=change=>{
  for(const watcher of watchers.get(change.entry.board)??[]) {
   try { watcher.change(change); } catch(error) { console.error(`A watcher of a board failed: ${/** @type {Error} */(error).message}`); }
  }
 };
 /**
  * Each board's line of transactions, in the order they locked it. A board's changes are made one at a time, but two
  * commits answered on two connections can reach this process in either order: the line sends each transaction's
  * changes only once every one before it is done, so they go out in the order they were made.
  * @type {Map<string,Turn[]>}
  */
 const lines=new Map();
 /**
  * Who is told of a person's notifications once they are committed (#1377), by `<company> <person>`: each open page's
  * bell; and, under the key `*`, whoever sends them on to the person's browsers (the push, store/notifications.mjs).
  * @type {Map<string,Set<(note:Note)=>void>>}
  */
 const noticers=new Map();
 /** A committed notification, handed to its person's bells and to the push. @param {Note} note */
 const notice=note=>{
  for(const noticer of [...noticers.get(`${note.company} ${note.person}`)??[],...noticers.get('*')??[]]) {
   try { noticer(note); } catch(error) { console.error(`Telling of a notification failed: ${/** @type {Error} */(error).message}`); }
  }
 };
 /** @param {string} board */
 const takeTurn=board=>{
  const turn={changes:[],done:false};
  const line=lines.get(board)??[];
  lines.set(board,line);
  line.push(turn);
  return turn;
 };
 /** @param {string} board */
 const sendInTurn=board=>{
  const line=lines.get(board)??[];
  while(line[0]?.done) for(const change of /** @type {Turn} */(line.shift()).changes) broadcast(change);
  if(!line.length) lines.delete(board);
 };
 /**
  * A transaction in a Company: the database lets it reach that Company's rows alone (the policies of the Add-on's
  * tables), and each query names the Company too. The changes it recorded are sent once it has committed, never before.
  * `snapshot` reads every query from one view of the database (a board and the newest of its changes it holds).
  * Every other transaction is `fenced` (#1628): it holds the Company's lock shared and goes on only while the Plan board
  * is still on for the Company under the turn-on the gate let the request through under (erase says why). A snapshot is
  * read only, so it leaves nothing behind for the fence to keep out; the Add-on's own work, not a person's, leaves it
  * out too (remind).
  * @template T @param {{company:string,onSince?:string|null}} by the Company, and the turn-on the gate named (Asker)
  * @param {(db:Connection)=>Promise<T>} work @param {{snapshot?:boolean,fenced?:boolean}} [options] @returns {Promise<T>}
  */
 const inCompany=async({company,onSince=null,person=null},work,{snapshot=false,fenced=!snapshot}={})=>{
  const client=await pool.connect();
  /** @type {Change[]} */
  const changes=[];
  /** @type {Map<string,Turn>} */
  const turns=new Map();
  /** @type {Set<string>} */
  const mirrors=new Set();
  /** @type {Note[]} */
  const notes=[];
  let committed=false, committing=false;
  try {
   await client.query(snapshot?'begin isolation level repeatable read read only':'begin');
   await client.query("select set_config('plan_board.company',$1,true)",[company]);
   // Who reads, for the reads that answer each person differently in SQL (rows.mjs cardColumns, a card's voters, #2825):
   // none for a visitor or the Add-on's own work.
   await client.query("select set_config('plan_board.reader',$1,true)",[person??'']);
   if(fenced) {
    await client.query(`select pg_advisory_xact_lock_shared(${companyLock})`,[company]);
    // Turned off since the gate let the request through, even if turned on again since: the gate's own answer now, the
    // missing page.
    if(!(await client.query('select public.plan_board_on($1::uuid,$2::timestamptz) as "on"',[company,onSince])).rows[0].on) throw notFound();
    // A person who deleted their account writes nothing more (#2086): a request the gate let through before the deletion
    // that reaches this lock after their rows were erased (store/erase.mjs, which holds it whole) brings none back.
    if(person&&(await client.query("select 1 from public.addon_person_erasures where addon='plan-board' and person_id=$1 limit 1",[person])).rows.length) throw notFound();
   }
   // A board this transaction locked takes its place in the board's line (takeTurn), in the order it was locked.
   const took=(/** @type {string} */ board)=>{ if(!turns.has(board)) turns.set(board,takeTurn(board)); };
   // A board unlocked again by a rollback to a savepoint (undo, #1391) leaves the line, letting the next go.
   const gaveBack=(/** @type {string} */ board)=>{ const turn=turns.get(board); if(!turn) return; turns.delete(board); turn.done=true; sendInTurn(board); };
   const done=await work({query:async(text,values)=>(await client.query(text,values)).rows,changes,turns,took,gaveBack,mirrors,notes,mailing,words});
   committing=true;
   await client.query('commit');
   committed=true;
   return done;
  } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
  finally {
   client.release();
   // A change is sent once its transaction has committed, never before; one that rolled back sends nothing, and its
   // turn lets the next go.
   if(committed) for(const change of changes) { const turn=turns.get(change.entry.board); if(turn) turn.changes.push(change); else broadcast(change); }
   // A commit whose answer was lost may have been saved all the same: whoever watches its boards, or a board holding a
   // mirror of a card it changed, may have missed a change, and is told so (their page reads the board again).
   else if(committing) for(const board of new Set([...changes.map(change=>change.entry.board),...mirrors])) for(const watcher of watchers.get(board)??[]) {
    try { watcher.lost(); } catch(error) { console.error(`A watcher of a board failed: ${/** @type {Error} */(error)?.message ?? error}`); }
   }
   for(const [board,turn] of turns) { turn.done=true; sendInTurn(board); }
   // A notification reaches its person once its transaction has committed, never before (#1377).
   if(committed) for(const note of notes) notice(note);
   if(committed) for(const board of mirrors) for(const watcher of watchers.get(board)??[]) {
    try { watcher.mirror?.(); } catch(error) { console.error(`A watcher of a board failed: ${/** @type {Error} */(error).message}`); }
   }
  }
 };
 return {pool,watchers,noticers,inCompany,mailing,mail,words};
}
