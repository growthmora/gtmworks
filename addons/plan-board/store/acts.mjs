import { guest, visitor } from '../contract.mjs';
import { imageTypes } from '../files.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedCard, lockedList, notFound, readBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { cardForAgent } from './agent.mjs';
import { coverSet } from './attachments.mjs';
import { boardMade } from './boards.mjs';
import { addOne, changeOne } from './cards.mjs';
import { roomFor } from './checklists.mjs';
import { commentBody, commentRead } from './comments.mjs';
import { listDropped, takeFile } from './copies.mjs';
import { origin, step } from './positions.mjs';
import { aboutCard, cardRead, nameOf } from './rows.mjs';

// The AI acts on a Plan card (#1385, spec #1365, ADR 0045 item 5), done by the Company's main Agent and offered as
// suggestions: summarise a card, suggest a checklist, make a cover image, make a card from an image. A person asks one;
// it is written here (plan_board.agent_acts) and for gtmworks's worker (public.plan_board_acts) in one transaction, and
// the worker starts the main Agent's Run (lib/plan-board-acts.mjs). The Agent's tools, acting for that person through
// gtmworks's route (lib/plan-board-agent.mjs, contract.mjs gateHeaders.act), read the card (or the list and the image)
// and hand one suggestion. It is offered to the person who asked and to no one else. Adding it is their own change, made
// as they make any change, recorded under their name; dismissing it changes nothing. Once decided, what the Agent
// suggested is not kept: its words are cleared, a file the person added becomes the card's attachment, and one they did
// not is deleted.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./copies.mjs').Stored} Stored */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {'summary'|'checklist'|'cover'|'card'|'board'} Act */

/** The acts on a card; a card made from an image is asked in a list. */
export const cardActs=Object.freeze(['summary','checklist','cover']);
/** The most items a suggested checklist holds. */
export const mostItems=30;
/** What a card is made from: a PNG, JPEG or WebP image smaller than 2 MB, as the REA reading records (#1385). */
export const cardImageTypes=Object.freeze(['image/png','image/jpeg','image/webp']);
export const largestCardImage=2*1024*1024;
/** The longest prompt a person gives an act. */
const longestPrompt=1000;
/** The longest summary, card description or checklist item, as a comment's, a description's and an item's are. */
const longest=16384;
/** The most lists a proposed board holds, the most cards one of its lists holds, and the most cards in all (#2451). */
const mostLists=12;
const mostListCards=20;
const mostBoardCards=100;

/** How an act stands, as gtmworks's worker wrote it: waiting for its Run, working, or how its Run ended. */
const stateSql=`case when n.outcome is not null then n.outcome when n.started_at is not null then 'working' else 'waiting' end`;
/** An act as the person's page draws it. */
/** What the Agent suggested is offered only once its Run completed: until then the Agent may still replace it, and a Run
 * refused or withdrawn (its card moved to another board, say) offers nothing, even when the worker closed it as completed
 * after the move. */
const offered=`coalesce(n.outcome='completed' and n.withdrawn_at is null,false)`;
const actColumns=`x.id,x.act,x.card_id as card,x.list_id as list,x.asked_at as "askedAt",case when ${offered} then x.suggestion end as suggestion,
 ${offered} and x.suggestion_file is not null as "suggestedImage",x.image is not null as "sentImage",coalesce(${stateSql},'refused') as state`;
const actOf=row=>({...row,askedAt:new Date(row.askedAt).toISOString()});

/**
 * Refused for anyone the main Agent does not act for: a Guest and a visitor have no Agent (ADR 0033 item 5), and a
 * Viewer changes no card. @param {Asker} by
 */
function asksAgent(by) {
 if(!by.person||by.role===guest||by.role===visitor||by.role==='viewer') throw new Refused(403,'noAgent');
 // The Company's Administrator turned AI off for the whole Company (#3704, Settings › Company): no act is asked.
 if(by.companyAiOff) throw new Refused(403,'companyAiOff');
}
/** A new act, written for the page and for the worker in one transaction. */
async function written(db,by,{board,card=null,list=null,act,prompt=null,image=null}) {
 const [made]=await db.query(`insert into public.plan_board_acts(company_id,board_id,card_id,list_id,act,person_id,prompt) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
  [by.company,board,card,list,act,by.person,prompt]);
 await db.query(`insert into plan_board.agent_acts(id,company_id,board_id,card_id,list_id,person_id,act,image,image_type,image_size) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [made.id,by.company,board,card,list,by.person,act,image?.id??null,image?.type??null,image?.size??null]);
 const [read]=await db.query(`select ${actColumns} from plan_board.agent_acts x left join public.plan_board_acts n on n.id=x.id where x.id=$1`,[made.id]);
 return actOf(read);
}
/**
 * The open acts of a Plan card, list or board being deleted, withdrawn in the deleting transaction: gtmworks's worker
 * refuses each, starts no Run for it, and takes back the grant of one it started (#1385), as a mention's (#1384).
 * @param {Connection} db @param {'card_id'|'board_id'} of @param {string} id
 */
export const withdrawActs=async(db,of,id)=>{
 await db.query(`update public.plan_board_acts set withdrawn_at=now() where ${of}=$1 and ended_at is null and withdrawn_at is null`,[id]);
};
/**
 * The open acts of a Plan card, or of a list and its cards, moved to another board, withdrawn in the moving transaction
 * before the move: their Runs' grants reach the board they were asked on, which no longer holds them. Withdrawn first,
 * the Run rows are locked before the move's cascade reaches the acts' own rows, the order every act path locks in.
 * @param {Connection} db @param {{card?:string,list?:string}} moved
 */
export const withdrawMovedActs=async(db,{card,list})=>{
 if(card) return withdrawActs(db,'card_id',card);
 await db.query(`update public.plan_board_acts set withdrawn_at=now() where (list_id=$1 or card_id in (select id from plan_board.cards where list_id=$1))
  and ended_at is null and withdrawn_at is null`,[list]);
};
/** One of the person's own acts, locked for their decision: undecided. @param {Connection} db @param {Asker} by @param {string} id */
async function ownAct(db,by,id) {
 // The Run's row locked first, then the act's: the order a suggestion, a move and a delete lock them in, so none waits
 // on another for ever.
 await db.query('select 1 from public.plan_board_acts where id=$1 and company_id=$2 and person_id=$3 for update',[idOf(id),by.company,by.person]);
 const [act]=await db.query(`select x.id,x.act,x.board_id as board,x.card_id as card,x.list_id as list,x.image,x.image_type,x.image_size,x.suggestion,x.suggestion_file,x.suggestion_type,x.suggestion_size,
  ${offered} as offered from plan_board.agent_acts x left join public.plan_board_acts n on n.id=x.id
  where x.id=$1 and x.company_id=$2 and x.person_id=$3 and x.decided_at is null for update of x`,[idOf(id),by.company,by.person]);
 if(!act) throw notFound();
 return act;
}
/** The act decided, with nothing of what the Agent suggested kept, and its Run's grant ended if it still goes on. */
async function decided(db,act,decision) {
 await db.query(`update plan_board.agent_acts set decided_at=now(),decision=$2,suggestion=null,suggestion_file=null,suggestion_type=null,suggestion_size=null,image=null,image_type=null,image_size=null where id=$1`,[act.id,decision]);
 await db.query('update public.plan_board_acts set withdrawn_at=now() where id=$1 and ended_at is null and withdrawn_at is null',[act.id]);
}

/**
 * The act the main Agent asking acts in: of the Company, done by that Agent for the person it acts for, its grant handed
 * to the Engine, its Run not ended, and not decided by the person yet. Any other is refused. A suggestion is written
 * holding its Run's row (`lock`), so the worker closes the Run before the write or after it, never between the check
 * and the write: a Run's suggestion is never replaced once the Run ended.
 * @param {Connection} db @param {Asker} by @param {{lock?:boolean}} [opts]
 */
async function agentAct(db,by,{lock=false}={}) {
 if(!by.agent||!by.act||!by.person) throw new Refused(403,'notAnAgent');
 const [act]=await db.query(`select n.id,n.act,n.board_id as board,n.card_id as card,n.list_id as list,x.image,x.image_type
  from public.plan_board_acts n join plan_board.agent_acts x on x.id=n.id and x.decided_at is null
  where n.id=$1 and n.company_id=$2 and n.agent_id=$3 and n.person_id=$4 and n.session is not null and n.ended_at is null and n.withdrawn_at is null${lock?' for update of n':''}`,
  [by.act,by.company,by.agent,by.person]);
 if(!act) throw new Refused(403,'runEnded');
 return act;
}
/** The board the Agent asked about, when it named one: its act's alone. @param {{id:string,board:string|null}} act @param {unknown} board */
function sameBoard(act,board) {
 // A board act (#2451) names no board (#3420): its Run's grant names the act itself in a board's place (lib/plan-board-acts.mjs).
 const own=act.board??act.id;
 if(board!==undefined&&board!==null&&board!==''&&(typeof board!=='string'||board.toLowerCase()!==own)) throw new Refused(403,'otherBoard');
}
/**
 * What the person asked for in their own words, for a checklist or a cover: trimmed, at most 1000 characters, or none.
 * @param {string} act @param {unknown} prompt
 */
function promptOf(act,prompt) {
 if(prompt===undefined||prompt===null||(typeof prompt==='string'&&!prompt.trim())) return null;
 if(act==='summary'||typeof prompt!=='string') throw new Refused(400,'actInvalid');
 const said=prompt.replace(/\s+/g,' ').trim();
 if([...said].length>longestPrompt) throw new Refused(400,'promptTooLong');
 return said;
}
/** A suggestion's text: trimmed, 1 to `longest` characters. @param {unknown} value @param {string} missing */
function textOf(value,missing) {
 if(typeof value!=='string'||!value.trim()) throw new Refused(400,missing);
 const text=value.replace(/\r\n?/g,'\n').trim();
 if([...text].length>longest) throw new Refused(400,'suggestionTooLong');
 return text;
}
/**
 * What the Agent suggests for its act, checked as the person's own change would be: a summary's text, a checklist's
 * name and its items (1 to 30), or a card's name and description. Anything else is refused.
 * @param {Act} act @param {Record<string,unknown>} body
 */
export function suggestionOf(act,body) {
 if(act==='summary') return {text:textOf(body.summary,'summaryMissing')};
 if(act==='checklist') {
  const asked=/** @type {any} */(body.checklist);
  if(!asked||typeof asked!=='object'||!Array.isArray(asked.items)||!asked.items.length) throw new Refused(400,'checklistMissing');
  if(asked.items.length>mostItems) throw new Refused(400,'tooManyItems');
  return {name:nameOf(asked.name,512),items:asked.items.map(item=>nameOf(item,longest))};
 }
 if(act==='card') {
  const asked=/** @type {any} */(body.card);
  if(!asked||typeof asked!=='object') throw new Refused(400,'cardMissing');
  const description=asked.description===undefined||asked.description===null||asked.description===''?'':textOf(asked.description,'cardMissing');
  return {name:nameOf(asked.name,longest),description};
 }
 if(act==='board') {
  // Named `plan`, not `board`: the Engine's tool sends the board its grant reaches as `board` (plan.py).
  const asked=/** @type {any} */(body.plan);
  if(!asked||typeof asked!=='object'||!Array.isArray(asked.lists)||!asked.lists.length) throw new Refused(400,'planMissing');
  if(asked.lists.length>mostLists) throw new Refused(400,'tooManyLists');
  const lists=asked.lists.map((/** @type {any} */ list)=>{
   if(!list||typeof list!=='object') throw new Refused(400,'planMissing');
   const cards=list.cards===undefined||list.cards===null?[]:list.cards;
   if(!Array.isArray(cards)) throw new Refused(400,'planMissing');
   if(cards.length>mostListCards) throw new Refused(400,'tooManyCards');
   return {name:nameOf(list.name,512),cards:cards.map((/** @type {any} */ card)=>{
    if(typeof card==='string') return {name:nameOf(card,longest),description:''};
    if(!card||typeof card!=='object') throw new Refused(400,'planMissing');
    const description=card.description===undefined||card.description===null||card.description===''?'':textOf(card.description,'planMissing');
    return {name:nameOf(card.name,longest),description};
   })};
  });
  if(lists.reduce((all,list)=>all+list.cards.length,0)>mostBoardCards) throw new Refused(400,'tooManyCards');
  return {name:nameOf(asked.name,512),lists};
 }
 throw new Refused(400,'imageOnly');
}

/** @param {StoreFrame} frame */
export const actsStore=({inCompany})=>({

  /**
   * An AI act asked on an open Plan card the person may change (#1385): summarise it, suggest a checklist, or make a
   * cover image, each of the last two with what the person describes, if they do. One of each kind waits at a time:
   * asked again while one waits, the one waiting is the answer.
   * @param {Asker} by @param {string} cardId @param {{act?:unknown,prompt?:unknown}} body
   */
  askAct:(by,cardId,body)=>inCompany(by,async db=>{
   asksAgent(by);
   if(typeof body.act!=='string'||!cardActs.includes(body.act)) throw new Refused(400,'actInvalid');
   const prompt=promptOf(body.act,body.prompt);
   const card=await lockedCard(db,by,cardId);
   // A summary is added as a comment: a person who may not comment on the card is not offered one they cannot add.
   if(body.act==='summary') await lockedCard(db,by,card.id,{may:'comment'});
   // A withdrawn act (its card moved here from another board) is not the one waiting: a new one is asked on this board.
   const [waiting]=await db.query(`select ${actColumns} from plan_board.agent_acts x join public.plan_board_acts n on n.id=x.id
    where x.card_id=$1 and x.person_id=$2 and x.act=$3 and x.decided_at is null and n.ended_at is null and n.withdrawn_at is null`,[card.id,by.person,body.act]);
   if(waiting) return actOf(waiting);
   return written(db,by,{board:card.board,card:card.id,act:body.act,prompt});
  }),

  /**
   * A board the person describes, proposed by the main Agent (#2451): asked on no board, there being none yet (#3420), with their words. One
   * waits at a time: asked again while one waits, the one waiting is the answer. A Viewer, a Guest and a visitor have
   * none (asksAgent): a Viewer makes no board. @param {Asker} by @param {{prompt?:unknown}} body
   */
  askBoardAct:(by,body)=>inCompany(by,async db=>{
   asksAgent(by);
   const prompt=promptOf('board',body.prompt);
   if(!prompt) throw new Refused(400,'promptMissing');
   // The person's own lock, held to the end of the transaction, keeps one act waiting when two tabs ask at once: the row
   // of their Drawer was that lock until the Drawer went (#3420).
   await db.query("select pg_advisory_xact_lock(hashtextextended('plan_board board act '||$1::text||' '||$2::text,0))",[by.company,by.person]);
   const [waiting]=await db.query(`select ${actColumns} from plan_board.agent_acts x join public.plan_board_acts n on n.id=x.id
    where x.person_id=$1 and x.act='board' and x.company_id=$2 and x.decided_at is null and n.ended_at is null and n.withdrawn_at is null`,[by.person,by.company]);
   if(waiting) return actOf(waiting);
   return written(db,by,{board:null,act:'board',prompt});
  }),

  /**
   * The person's newest board act they have not decided yet (#2451), with where its Run stands and the board the Agent
   * proposed once it did; null when there is none. @param {Asker} by
   */
  boardAct:by=>inCompany(by,async db=>{
   if(!by.person||by.role===guest||by.role===visitor) return {act:null,administrator:false};
   const [row]=await db.query(`select ${actColumns},n.prompt from plan_board.agent_acts x left join public.plan_board_acts n on n.id=x.id
    where x.person_id=$1 and x.company_id=$2 and x.act='board' and x.decided_at is null order by x.asked_at desc,x.id limit 1`,[by.person,by.company]);
   return {act:row?actOf(row):null,administrator:by.role==='owner'};
  },{snapshot:true}),

  /**
   * A Plan card made from an image the person sent in an open list they may add cards to (#1385): the image is kept
   * for the main Agent to read, and the card it suggests is offered to them.
   * @param {Asker} by @param {string} listId @param {{stored:Stored}} file
   */
  askCardFromImage:(by,listId,{stored})=>inCompany(by,async db=>{
   asksAgent(by);
   const list=await lockedList(db,by,listId);
   if(list.archivedAt) throw notFound();
   if(!cardImageTypes.includes(stored.type)) throw new Refused(400,'notCardImage');
   if(Number(stored.size)>=largestCardImage) throw new Refused(400,'cardImageTooLarge');
   await takeFile(db,by.company,stored);
   return written(db,by,{board:list.board,list:list.id,act:'card',image:stored});
  }),

  /**
   * The person's own acts on a board that they have not decided yet, oldest first, each with where its Run stands and
   * what the Agent suggested once it did; and whether they are an Administrator, who adds a missing model sign-in.
   * @param {Asker} by @param {string} boardId
   */
  actsOn:(by,boardId)=>inCompany(by,async db=>{
   const board=await readBoard(db,by,boardId);
   if(!by.person||by.role===guest||by.role===visitor) return {acts:[],administrator:false};
   const rows=await db.query(`select ${actColumns} from plan_board.agent_acts x left join public.plan_board_acts n on n.id=x.id
    where x.board_id=$1 and x.person_id=$2 and x.decided_at is null order by x.asked_at,x.id`,[board.id,by.person]);
   return {acts:rows.map(actOf),administrator:by.role==='owner'};
  },{snapshot:true}),

  /**
   * An image of one of the person's own undecided acts, for their page: the cover the Agent made (`suggested`), or the
   * picture they sent for a card (`sent`), while they still read its board; a cover only once its Run completed. @param {Asker} by @param {string} id @param {'suggested'|'sent'} which
   */
  actImage:(by,id,which)=>inCompany(by,async db=>{
   const [found]=await db.query(`select x.board_id as board,${which==='sent'?'x.image as file,x.image_type as type':`x.suggestion_file as file,x.suggestion_type as type,${offered} as offered`}
    from plan_board.agent_acts x left join public.plan_board_acts n on n.id=x.id
    where x.id=$1 and x.company_id=$2 and x.person_id=$3 and x.decided_at is null`,[idOf(id),by.company,by.person]);
   if(!found?.file||(which==='suggested'&&!found.offered)) throw notFound();
   // Only while the person still reads the act's board: one taken off a private board reads nothing of it.
   await readBoard(db,by,found.board);
   return {file:found.file,type:found.type,name:which==='sent'?'image':'cover'};
  },{snapshot:true}),

  /**
   * The suggestion added, as the person's own change (#1385), recorded under their name as they would make it by hand:
   * the summary as their comment on the card, the checklist on the card, the image as the card's cover (attached first),
   * or the card at the end of its list with its description and the image they sent as its cover. Answers what changed.
   * @param {Asker} by @param {string} id
   */
  addAct:(by,id)=>inCompany(by,async db=>{
   asksAgent(by);
   // The act's board locked first, as a move locks it before the Run's row and the act's own: adding and moving wait on
   // each other in one order, never each on the other. An act whose card moved meanwhile is read again by the page.
   const [on]=await db.query('select board_id as board from plan_board.agent_acts where id=$1 and company_id=$2 and person_id=$3',[idOf(id),by.company,by.person]);
   if(!on) throw notFound();
   // A board act names no board (#3420).
   if(on.board) await readBoard(db,by,on.board,{lock:true});
   const act=await ownAct(db,by,id);
   if(act.board!==on.board) throw new Refused(409,'changed');
   if(!act.offered||(!act.suggestion&&!act.suggestion_file)) throw new Refused(409,'nothingSuggested');
   const asked=act.suggestion??{};
   let card;
   if(act.act==='board') {
    // The board made as the person makes one by hand, the Company's, with its lists and cards in the order proposed.
    asksAgent(by);
    const made=await boardMade(db,by,asked.name,'company');
    for(const [n,list] of asked.lists.entries()) {
     const [row]=await db.query('insert into plan_board.lists(company_id,board_id,name,position,created_by) values ($1,$2,$3,$4,$5) returning id,position',
      [by.company,made.id,list.name,origin+n*step,by.person]);
     await recordActivity(db,by,{board:made.id,list:row.id,kind:'list.created',after:{name:list.name,position:row.position}});
     for(const each of list.cards) {
      const card=await addOne(db,by,row.id,{name:each.name});
      if(each.description) await changeOne(db,by,card.id,{description:each.description});
     }
    }
    await decided(db,act,'added');
    return {board:{id:made.id,name:made.name}};
   }
   if(act.act==='summary') {
    const locked=await lockedCard(db,by,act.card,{may:'comment'});
    // Written as the person's comment, mentioning no Agent: adding a summary asks no one anything. A card or a board it
    // mentions is one the person reads, as in a comment they write (#2455).
    const said=await commentBody(db,null,locked.board,asked.text,{},by);
    const [made]=await db.query('insert into plan_board.comments(company_id,board_id,card_id,person_id,body,mentions) values ($1,$2,$3,$4,$5,$6) returning id',
     [by.company,locked.board,locked.id,by.person,said.body,said.mentions]);
    await recordActivity(db,by,{...aboutCard(locked),kind:'comment.added',after:{comment:made.id}});
    await decided(db,act,'added');
    return {card:await cardRead(db,locked.id),comment:await commentRead(db,made.id)};
   }
   if(act.act==='checklist') {
    card=await lockedCard(db,by,act.card);
    if(card.mirror_of) throw new Refused(400,'mirrorCard');
    // Its items are within a checklist's limit (mostItems here); the card's checklists are held to theirs (#1664).
    await roomFor(db,'checklists',card.id);
    const [{last}]=await db.query('select max(position) as last from plan_board.checklists where card_id=$1',[card.id]);
    const position=last===null?origin:last+step;
    const [made]=await db.query('insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by) values ($1,$2,$3,$4,$5,$6) returning id',
     [by.company,card.board,card.id,asked.name,position,by.person]);
    const items=await db.query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,created_by)
     select $1,$2,$3,u.name,$4::double precision+(u.n-1)*$5::double precision,$6 from unnest($7::text[]) with ordinality u(name,n) returning id,name,position`,
     [by.company,card.board,made.id,origin,step,by.person,asked.items]);
    items.sort((a,b)=>a.position-b.position);
    await recordActivity(db,by,{...aboutCard(card),kind:'checklist.added',after:{checklist:made.id,name:asked.name,position,items:items.map(item=>({item:item.id,name:item.name,position:item.position}))}});
   } else if(act.act==='cover') {
    card=await lockedCard(db,by,act.card);
    card=await covered(db,by,card,{file:act.suggestion_file,type:act.suggestion_type,size:act.suggestion_size},'cover');
   } else {
    const made=await addOne(db,by,act.list,{name:asked.name});
    if(asked.description) await changeOne(db,by,made.id,{description:asked.description});
    card=await covered(db,by,await lockedCard(db,by,made.id),{file:act.image,type:act.image_type,size:act.image_size},'image');
   }
   await decided(db,act,'added');
   return {card:await cardRead(db,card.id)};
  }),

  /** The suggestion dismissed: nothing on the board changes, and its files are deleted. @param {Asker} by @param {string} id */
  dismissAct:(by,id)=>inCompany(by,async db=>{
   const act=await ownAct(db,by,id);
   await listDropped(db,by.company,[act.suggestion_file,act.image].filter(Boolean));
   await decided(db,act,'dismissed');
   return {dismissed:act.id};
  }),

  // ---------- the main Agent's tools in an act's Run (gtmworks's route for them, routes/acts.mjs actTools) ----------

  /**
   * What the act is about, as the person it acts for reads it: its card (as a mention's tool reads it), or for a card
   * made from an image, its board's and list's names and the image to read. Refused once the Run has ended.
   * @param {Asker} by @param {{board?:unknown}} [asked]
   */
  agentActRead:(by,{board}={})=>inCompany(by,async db=>{
   const act=await agentAct(db,by);
   sameBoard(act,board);
   if(act.card) return {act:act.act,...await cardForAgent(db,by,act.board,act.card)};
   // A board to propose (#2451) reads nothing: there is no board yet.
   if(act.act==='board') return {act:'board'};
   const access=await readBoard(db,by,act.board);
   const [list]=await db.query('select id,name from plan_board.lists where id=$1 and board_id=$2',[act.list,act.board]);
   if(!list) throw notFound();
   return {act:act.act,board:{id:access.id,name:access.name},list,image:{type:act.image_type}};
  },{snapshot:true}),

  /** The act, for the route that reads its board through the board's own read. @param {Asker} by @param {{board?:unknown}} [asked] */
  agentActBoard:(by,{board}={})=>inCompany(by,async db=>{
   const act=await agentAct(db,by);
   sameBoard(act,board);
   if(act.act==='board') throw new Refused(400,'boardAct');
   return act;
  },{snapshot:true}),

  /** The image the person sent for a card, for the Agent to look at. @param {Asker} by */
  agentActImage:by=>inCompany(by,async db=>{
   const act=await agentAct(db,by);
   if(!act.image) throw notFound();
   return {file:act.image,type:act.image_type,name:'image'};
  },{snapshot:true}),

  /**
   * The Agent's suggestion for its act (#1385), in place of any it handed before: kept for the person to add or not.
   * Nothing on the board changes. @param {Asker} by @param {Record<string,unknown>} body
   */
  agentSuggest:(by,body)=>inCompany(by,async db=>{
   const act=await agentAct(db,by,{lock:true});
   sameBoard(act,body.board);
   const suggestion=suggestionOf(act.act,body);
   const [saved]=await db.query('update plan_board.agent_acts set suggestion=$2,suggested_at=now() where id=$1 and decided_at is null returning id',[act.id,JSON.stringify(suggestion)]);
   if(!saved) throw new Refused(403,'runEnded');
   return {act:act.id,suggested:act.act};
  }),

  /**
   * The cover image the Agent made for its act, stored by gtmworks's gate in the Company's folder, in place of any it
   * handed before (that one is deleted). An image alone. @param {Asker} by @param {{stored:Stored}} file
   */
  agentSuggestImage:(by,{stored})=>inCompany(by,async db=>{
   const act=await agentAct(db,by,{lock:true});
   if(act.act!=='cover') throw new Refused(400,'notCoverAct');
   if(!imageTypes.includes(stored.type)) throw new Refused(400,'notImage');
   // Read undecided before the file is taken: one refused here is dropped as any refused upload is.
   const [before]=await db.query('select suggestion_file as file from plan_board.agent_acts where id=$1 and decided_at is null for update',[act.id]);
   if(!before) throw new Refused(403,'runEnded');
   await takeFile(db,by.company,stored);
   await listDropped(db,by.company,before?.file?[before.file]:[]);
   await db.query('update plan_board.agent_acts set suggestion_file=$2,suggestion_type=$3,suggestion_size=$4,suggested_at=now() where id=$1',[act.id,stored.id,stored.type,stored.size]);
   return {act:act.id,suggested:'cover'};
  }),
});

/**
 * An act's image attached to a card under the person's name and made its cover, as an uploaded cover is (#1375): the
 * file becomes the attachment's, no longer the act's. @param {Connection} db @param {Asker} by @param {any} card
 * @param {{file:string,type:string,size:number|string}} image @param {string} name
 */
async function covered(db,by,card,{file,type,size},name) {
 const extension=type.split('/')[1]==='jpeg'?'jpg':type.split('/')[1];
 const [row]=await db.query(`insert into plan_board.attachments(company_id,board_id,card_id,name,file,type,size,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
  returning id,name,file,type,size,url,created_by as "by",created_at as "at"`,[by.company,card.board,card.id,`${name}.${extension}`,file,type,size,by.person]);
 await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_added',after:{attachment:{...row,size:Number(row.size),at:new Date(row.at).toISOString()}}});
 await coverSet(db,by,card,{attachment:row.id,colour:null,size:card.cover_size});
 return card;
}
