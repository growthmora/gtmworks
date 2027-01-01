import { createHash, randomBytes } from 'node:crypto';
import { heldNow } from './agent-pauses.mjs';
import { companyEngine } from './engine/handle.mjs';
import { runEnd } from './run-outcome.mjs';
import { workerUpkeep } from './upkeep-schedule.mjs';

// The Runs of the Agents Members mention on Plan cards (#1384, spec #1365, ADR 0045 item 4). The Add-on writes each
// mention with its comment (public.plan_board_mentions); this pass starts each one's Run through the Company's one way to
// the Engine (lib/engine/handle.mjs), on the Agent's own profile, in a session gtmworks names for the mention, so the
// comment opens it. The Run carries a grant its three tools hand gtmworks (lib/engine/gtmworks-plugin/plan.py,
// lib/plan-board-agent.mjs): good for the mention's board and card, for the Member who mentioned it, while the Run
// lasts. gtmworks keeps only the grant's hash. The pass then asks the Engine how each started Run is, and once it ended
// closes the mention, which ends the grant here, and takes the grant back from the plugin. A mention whose Member left
// the Company, or whose Agent is no longer picked for them, or whose Company turned the Plan board off, or whose comment,
// card or board was deleted (the Add-on withdraws it in the deleting transaction), is closed as
// refused before its Run starts, or with its grant ended if it had started; the Run itself is the Agent's, and goes on
// (ADR 0020). Nothing of the Run is kept: its session holds it.

/** The session a mention's Run works in: named by gtmworks, so the comment that answers it opens it. @param {string} mention */
export const mentionSession=mention=>`plan-mention-${mention}`;
/** A grant's hash, as gtmworks keeps it and reads it back (public.plan_board_mention_granted). @param {string} grant */
export const grantHash=grant=>createHash('sha256').update(grant,'utf8').digest('hex');
/** A new grant: 32 random bytes, written as the 43 characters public.plan_board_mention_granted reads. */
const newGrant=()=>randomBytes(32).toString('base64url');

/**
 * What the Agent is asked: who mentioned it where, and its three tools. The comment itself is read with the card, as the
 * Member who wrote it reads it now. With no person, a rule another Agent of the board made asks it (#5563).
 * @param {{name:string}|null} person
 */
export function mentionInput(person) {
 return [
  person?`A Member, ${person.name}, mentioned you in a comment on a Plan card and is waiting for your answer there.`
   :'A rule of a Plan board you are a member of, made by an Agent that manages the board, mentioned you in a comment on a Plan card, which hands you the work it names.',
  'Read the card with the gtmworks_plan_card tool: its comments are there, and `mentionedIn` names the one that mentioned you. Read the rest of its board with gtmworks_plan_board if you need it.',
  'Then answer on the card with the gtmworks_plan_comment tool, in the language of the comment, attaching any file you made for it: that comment is what they will read. Plan card tools reach this card and its board only, and only while this Run lasts.',
 ].join('\n\n');
}

/**
 * How the worker drives one kind of Plan card Run (a mention here, an AI act in lib/plan-board-acts.mjs): the list it
 * reads, the table it writes, how a grant is read again, the session and idempotency key a row's Run takes, the words the
 * Agent is asked, what is written beside the grant, what the plugin is handed, and the outcome a Run's end closes it with.
 * @typedef {{name:string,work:string,granted:string,table:string,session:(id:string)=>string,key:(id:string)=>string,
 *  input:(db:any,row:any)=>Promise<string>,kept?:(row:any)=>Record<string,unknown>,handed:(row:any)=>{board:string,card:string,mention:string},
 *  outcome?:(end:import('./run-outcome.mjs').RunEnd)=>string}} RunKind
 */

/** A mention's Run, as the worker drives it. @type {RunKind} */
const mentionRuns={
 name:'mention',work:'plan_board_mention_work',granted:'plan_board_mention_granted',table:'plan_board_mentions',session:mentionSession,
 key:id=>`plan-mention:${id}`,
 input:async(db,row)=>{
  if(!row.person_id) return mentionInput(null);
  const {data:person}=await db.from('people').select('name').eq('id',row.person_id).maybeSingle();
  return mentionInput({name:person?.name?.trim()||'A Member'});
 },
 handed:row=>({board:row.board_id,card:row.card_id,mention:row.id}),
};

/**
 * One pass: each open mention started, followed or closed.
 * @param {any} db the worker's database
 * @param {{health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,grantOf?:()=>string,engineOf?:(company:string)=>Promise<any>}} [options]
 */
export const keepPlanBoardMentions=(db,options)=>keepPlanBoardRuns(db,mentionRuns,options);

/**
 * One pass over one kind of Plan card Run: each open row started, followed or closed.
 * @param {any} db the worker's database @param {RunKind} kind
 * @param {{health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,grantOf?:()=>string,engineOf?:(company:string)=>Promise<any>}} [options]
 */
export async function keepPlanBoardRuns(db,kind,{health=workerUpkeep,grantOf=newGrant,engineOf=companyEngine}={}) {
 const done={started:0,ended:0,refused:0};
 /** @type {Map<string,any>} */ const engines=new Map();
 // Every open row, a page at a time after the last one read: one whose Engine does not answer never keeps the rest
 // from their turn.
 for(let after=null;;) {
  const {data:rows,error}=await db.rpc(kind.work,after?{after}:{});
  if(error) throw new Error(error.message);
  if(!rows?.length) break;
  await keepPage(db,kind,rows,done,engines,{health,grantOf,engineOf});
  if(rows.length<workPage) break;
  after=rows.at(-1).id;
 }
 return done;
}
/** The worker's list is read this many at a time (public.plan_board_mention_work, public.plan_board_act_work). */
const workPage=200;

/** One page of the worker's list. */
async function keepPage(db,kind,rows,done,engines,{health,grantOf,engineOf}) {
 const close=async(row,outcome)=>{
  const {error:failed}=await db.from(kind.table).update({ended_at:new Date().toISOString(),outcome}).eq('id',row.id).is('ended_at',null);
  if(failed) { console.error(`Plan board ${kind.name} not closed:`,row.id,failed.message); return false; }
  return true;
 };
 for(const row of rows) {
  // Refused: closed at once, whether its Engine answers or not, so its grant reaches nothing from now on.
  if(!row.allowed) {
   if(await close(row,'refused')) done.refused++;
   // Its grant taken back from the plugin too once it was handed there, whether the Run's start was written or not.
   if(row.session&&row.profile) {
    const on=await profileOf(engines,engineOf,row);
    await on?.plugin.endPlanRun({session:row.session}).catch(()=>null);
   }
   continue;
  }
  // A rule's mention of an Agent that is paused waits for the lift (#5938).
  if(row.held&&!row.started_at) continue;
  const engine=await engineFor(engines,engineOf,row);
  if(!engine||!health.ready(engine.address)) continue;
  const on=engine.on(row.profile);
  if(!on) continue;
  if(!row.started_at) {
   // The Engine itself is asked too: what the database has may be some seconds old.
   if(row.by_rule&&await heldNow(engine,row.company_id,row.profile).catch(()=>false)) continue;
   const began=await start(db,kind,on,row,grantOf);
   if(began) { done.started++; health.answered(engine.address); }
   else if(began===false) health.failed(engine.address);
   continue;
  }
  let read;
  try { read=await on.runs.read(row.run); } catch { read=null; }
  if(!read||read.state==='unreachable') { health.failed(engine.address); continue; }
  health.answered(engine.address);
  // A turn an Engine restart lost is paused and never finishes on its own (lib/engine.mjs): it failed the card.
  const end=read.state==='paused'?{end:'ended',outcome:'failed'}:runEnd(read);
  if(!end) { if(row.held) await cut(db,kind,on,row); continue; }
  const outcome=kind.outcome?.(end)??(end.end==='ended'&&!end.outcome?'completed':'failed');
  // A failed Run says what the Engine said of it, for whoever runs the install.
  if(outcome!=='completed') console.error(`Plan board ${kind.name} Run failed:`,row.id,read.state,end.end==='ended'?end.cause??'':'');
  if(await close(row,outcome)) done.ended++;
  await on.plugin.endPlanRun({session:row.session}).catch(()=>null);
 }
}

/** A rule's Run ended by a Pause (#5938, ADR 0105): its mention is open again with no Run, and starts once the Pause is lifted. One the
 * Engine did not stop is asked again next pass. */
async function cut(db,kind,on,row) {
 const stopped=await on.runs.stop(row.run).catch(()=>({state:'unreachable'}));
 // One that ended meanwhile is closed by the next read of it.
 if(stopped.state!=='stopped') return;
 const {error}=await db.from(kind.table).update({run:null,started_at:null,cut_at:new Date().toISOString()}).eq('id',row.id).is('ended_at',null);
 if(error) { console.error(`Plan board ${kind.name} not put back:`,row.id,error.message); return; }
 await on.plugin.endPlanRun({session:row.session}).catch(()=>null);
}

/** The Company's Engine, read once a pass. */
async function engineFor(engines,engineOf,row) {
 if(!engines.has(row.company_id)) engines.set(row.company_id,await engineOf(row.company_id).catch(()=>null));
 return engines.get(row.company_id);
}
/** The Agent's profile on its Company's Engine, read once a pass. */
async function profileOf(engines,engineOf,row) { return (await engineFor(engines,engineOf,row))?.on(row.profile)??null; }

/**
 * A row's Run started: its grant kept as a hash, with the words the Agent is asked the first time, and handed to the
 * plugin for the row's session, then the Run started there, the row's id its idempotency key (with when a Pause last cut it, #5938) and the same words each
 * try, so a start whose answer was lost is the same Run when asked again. A new grant each try: the last one, never
 * started, reaches nothing. Whether the row may still start is read again with the grant just before the Run is sent,
 * not only when the pass read its list. True once the Run is started and written, null when the
 * Company's Agents must be updated first.
 * @param {any} db @param {RunKind} kind @param {any} on @param {any} row @param {()=>string} grantOf
 */
async function start(db,kind,on,row,grantOf) {
 const session=row.session??kind.session(row.id);
 const input=row.input||await kind.input(db,row);
 const grant=grantOf();
 const {error:kept}=await db.from(kind.table).update({session,grant_hash:grantHash(grant),input,profile:row.profile,...kind.kept?.(row)}).eq('id',row.id).is('started_at',null);
 if(kept) { console.error(`Plan board ${kind.name} grant not kept:`,row.id,kept.message); return false; }
 const {data:still,error:unread}=await db.rpc(kind.granted,{asked:grant});
 if(unread||!still?.length) return false;
 const granted=await on.plugin.grantPlanRun({session,grant,...kind.handed(row)}).catch(()=>({state:'unreachable'}));
 // An Engine whose plugin has no such grant yet (#4491) is not failing: the row waits, and starts once it is updated.
 if(granted.state==='older') return null;
 if(granted.state!=='granted') return false;
 const run=await on.sessions.send({session,input,idempotencyKey:row.cut_at?`${kind.key(row.id)}:${Date.parse(row.cut_at)}`:kind.key(row.id)}).catch(()=>null);
 if(typeof run!=='string') return false;
 const {error:failed}=await db.from(kind.table).update({run,started_at:new Date().toISOString()}).eq('id',row.id).is('started_at',null);
 if(failed) { console.error(`Plan board ${kind.name} Run not written:`,row.id,failed.message); return false; }
 return true;
}
