import { guest, uuid, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { idOf, accessOf, lockedBoard, lockedCard, memberReads, notFound, readBoard, readsBoard, readsBoardOf } from './access.mjs';
import { entryColumns, recordActivity, voterShown } from './activity.mjs';
import { withdrawActs } from './acts.mjs';
import { copyCommentsByCopier, withdrawMentions } from './comments.mjs';
import { copyValues } from './custom-fields.mjs';
import { featuresOf } from './features.mjs';
import { copyAttachments, copyChecklists, copyFiles, copyStickers, labelsThere, listDropped, notErasing } from './copies.mjs';
import { positionOf, spreadAfter } from './positions.mjs';
import { aboutCard, cardColumns, cardOf, cardRead, cardRow, mirrored, nameOf, locationColumns } from './rows.mjs';

// The open card's actions (#1379, #1701): a copy or a mirror of it, deleting it from the archive, merging another into
// it, votes, and its JSON export.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * The parts of a Plan card a copy keeps, as the Copy form offers them (#1379, #1788, Trello's Keep list with its Custom
 * Fields, #2940) and paste, bulk copy and rules name them; its dates always come with it.
 */
const copyParts=Object.freeze(['checklists','labels','members','attachments','comments','stickers','fields']);

/**
 * A copy's request key (#1814), as its body names it: a uuid, none when the body has none (an older page), or null when
 * it is not a uuid.
 * @param {unknown} value
 */
export const requestOf=value=>value===undefined||value===null?'':typeof value==='string'&&uuid.test(value)?value.toLowerCase():null;
/**
 * The request key of a copy held in its transaction (#1814): a row in plan_board.copy_requests with this person's copies,
 * inserted once, so a second send of the key waits for the first to commit and answers with what it made. Returns the
 * copies an earlier send made, or null when this send is the first.
 * @param {Connection} db @param {Asker} by @param {string} request
 * @returns {Promise<string[]|null>}
 */
export async function claimCopyRequest(db,by,request) {
 const [held]=await db.query(`insert into plan_board.copy_requests(company_id,person_id,request_key) values ($1,$2,$3)
  on conflict (company_id,person_id,request_key) do update set cards=plan_board.copy_requests.cards returning cards`,[by.company,by.person,request]);
 return held.cards.length?held.cards:null;
}
/**
 * The copies an earlier send of a request key made, as the page reads them (#1814); one deleted since is named by its id.
 * @param {Connection} db @param {Asker} by @param {string[]} cards
 */
export async function readCopyRequest(db,by,cards) {
 const answers=[];
 for(const id of cards) {
  // Its contents are read only while the person reads the board it is on now (#1814): a card moved to a board they no
  // longer read is named by its id alone, and the one statement checks the board and reads the card from one snapshot,
  // so a move under way cannot slip between them.
  const [copy]=await db.query(`select ${cardColumns} from plan_board.cards c where c.id=$1 and c.company_id=$2
   and exists(select 1 from plan_board.people p where p.company_id=$2 and p.person_id=$3 and ${readsBoardOf('c.board_id')})`,
   [id,by.company,by.person??null]);
  answers.push(copy?cardOf(copy):{id});
 }
 return answers;
}
/**
 * Where a copy or a mirror of a Plan card is made (#1379): the card, of an open list, read by the person; the board it
 * goes on (its own unless the body names another of the Company), locked, of which the person is a Member or Admin; an
 * open list of that board, and a position in it.
 * @param {Connection} db @param {Asker} by @param {string} cardId @param {{board?:unknown,list?:unknown,position?:unknown}} body
 */
const placeFrom=async(db,by,cardId,body)=>{
 const [source]=await db.query(`select c.id,c.board_id as board,c.mirror_of,c.archived_at,c.cover_attachment,c.cover_colour,c.cover_size
  from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id=$1 and c.company_id=$2 and l.archived_at is null`,[idOf(cardId),by.company]);
 if(!source) throw notFound();
 await readBoard(db,by,source.board);
 const board=body.board===undefined||body.board===null?source.board:typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():null;
 if(!board) throw new Refused(400,'boardInvalid');
 try { await lockedBoard(db,by,board,{cards:true}); }
 catch(error) { throw board!==source.board&&error instanceof Refused&&error.status===404?new Refused(400,'boardInvalid'):error; }
 // The source is read again and held (a move waits for this copy), and its board is read again if a move came first:
 // nothing is copied from a board the person does not read.
 const [now]=await db.query('select board_id as board,mirror_of,archived_at,cover_attachment,cover_colour,cover_size from plan_board.cards where id=$1 for share',[source.id]);
 if(!now) throw notFound();
 if(now.board!==source.board) await readBoard(db,by,now.board);
 Object.assign(source,now);
 if(board!==source.board) await notErasing(db,source.board,board);
 const list=typeof body.list==='string'&&uuid.test(body.list)?body.list.toLowerCase():null;
 const [open]=list?await db.query('select id from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[list,board]):[];
 if(!open) throw new Refused(400,'listInvalid');
 return {source,board,list:open.id,position:positionOf(body.position)};
};

/**
 * A copy of a Plan card, by the name given, at a position of an open list of a board the person may change (its own or
 * another of the Company): with its description and its images (#1373), its Custom Fields' values on its own board
 * (#1386) when they are kept (#2940), its dates as they are, and the parts chosen of its checklists, labels, members
 * (those who read that board), attachments (each file its own stored copy, #1719, and an image its cover is made of),
 * comments (each written by the person copying, naming its original author, #1788) and stickers. A copy of a template is a card made from it, and is
 * no template. The copy is an activity entry of the board it is made on, naming the card it came from and what it kept.
 * A copy sent with a request key is made once: an earlier send of the key answers with the copies it made, and nothing is
 * copied or recorded again (#1814).
 * @param {Connection} db @param {Asker} by @param {string} cardId
 * @param {{name?:unknown,board?:unknown,list?:unknown,position?:unknown,keep?:unknown,request?:unknown}} body
 */
export async function copyOne(db,by,cardId,body) {
 const request=requestOf(body.request);
 if(request===null) throw new Refused(400,'requestInvalid');
 if(request) {
  const before=await claimCopyRequest(db,by,request);
  if(before) {
   const [copy]=await readCopyRequest(db,by,before);
   return {...copy,entries:0};
  }
 }
 const {source,board,list,position}=await placeFrom(db,by,cardId,body);
 if(source.mirror_of) throw new Refused(400,'mirrorCard');
 // An archived card is sent back to its board before it is copied, as before it is mirrored.
 if(source.archived_at) throw new Refused(400,'cardInvalid');
 const name=nameOf(body.name,16384);
 if(!Array.isArray(body.keep)||body.keep.some(part=>!copyParts.includes(part))) throw new Refused(400,'keepInvalid');
 const keep=copyParts.filter(part=>/** @type {unknown[]} */(body.keep).includes(part));
 // Its description always comes with it, its images copied as the copy's own files (#1373), its dates as they are, and
 // its location (#1389) where the board it goes to has the Map on: a board whose Admin left it off is given no location.
 const located=board===source.board||(await featuresOf(db,board)).map;
 const [made]=await db.query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,description,${locationColumns},created_by)
  select $1,$2,$3,$4,$5,start_at,due_at,complete,repeat,repeat_zone,reminder,description,${located?locationColumns:'null,null,null,null'},$7
  from plan_board.cards where id=$6 returning id`,[by.company,board,list,name,position,source.id,by.person]);
 await copyFiles(db,source.id,made.id,by.person);
 // Its attachments, each file copied in the storage as the copy's own (#1719); an image its cover is made of is the
 // copy's attachment, and a colour cover goes with the card whatever else is kept.
 const attachments=keep.includes('attachments')?await copyAttachments(db,by.company,source.id,made.id,by.person):new Map();
 const cover=source.cover_attachment
  ?attachments.has(source.cover_attachment)?{attachment:attachments.get(source.cover_attachment),colour:null,size:source.cover_size}:null
  :source.cover_colour?{attachment:null,colour:source.cover_colour,size:source.cover_size}:null;
 if(cover) await db.query('update plan_board.cards set cover_attachment=$2,cover_colour=$3,cover_size=$4 where id=$1',[made.id,cover.attachment,cover.colour,cover.size]);
 if(keep.includes('members')) {
  // Those the card shows (#1698, memberReads) who read the board it goes to: one who no longer reads its own board is
  // not put on the copy, as the copy's form does not count them.
  await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by,added_at)
   select $1,$2,$3,m.person_id,$4,m.added_at from plan_board.card_members m join plan_board.people p on p.person_id=m.person_id and p.company_id=$1
   join plan_board.cards s on s.id=m.card_id where m.card_id=$5 and ${readsBoard} and ${memberReads('s')}`,[by.company,board,made.id,by.person,source.id]);
 }
 if(keep.includes('labels')) {
  if(board===source.board) await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
   select company_id,board_id,$2,label_id from plan_board.card_labels where card_id=$1`,[source.id,made.id]);
  else await labelsThere(db,by,board,await db.query(`select $2::uuid as card,x.label_id as label from plan_board.card_labels x where x.card_id=$1`,[source.id,made.id]));
 }
 if(keep.includes('checklists')) await copyChecklists(db,by,source.id,made.id);
 if(keep.includes('stickers')) await copyStickers(db,by.company,source.id,made.id);
 if(keep.includes('comments')) await copyCommentsByCopier(db,by,source.id,made.id);
 // Its Custom Fields' values come with it on its own board when they are kept (#1386, #2940): Trello's Copy offers them.
 if(keep.includes('fields')) await copyValues(db,source.id,made.id);
 const change=await recordActivity(db,by,{board,list,card:made.id,kind:'card.created',after:{name,list,position,copiedFrom:source.id,kept:keep}});
 const spreadOut=await spreadAfter(db,change,'cards',list);
 if(request) await db.query('update plan_board.copy_requests set cards=$4 where company_id=$1 and person_id=$2 and request_key=$3',[by.company,by.person,request,[made.id]]);
 const copy=await cardRead(db,made.id);
 return spreadOut?{...copy,spreadOut}:copy;
}

/** The person's vote on a Plan card put on or taken off, in the transaction given (undo and repeat, #1391). @param {Connection} db @param {Asker} by @param {string} cardId @param {boolean} on */
export async function voteOn(db,by,cardId,on) {
 // Who may vote is Voting's setting (#2449): the board's Members and Admins, or anyone of the Company who reads the board
 // and changes boards (a Guest is no Member of the Company, and a Company Viewer changes nothing). Taking back one's own
 // vote is theirs whoever may vote now: a board that narrowed who votes keeps no vote its giver wants back.
 const card=await lockedCard(db,by,cardId,{may:'vote'});
 if(card.mirror_of) throw new Refused(400,'mirrorCard');
 if(!(await featuresOf(db,card.board)).voting) throw new Refused(403,'votingOff');
 const access=await accessOf(db,by,card.board);
 if(on&&!['admin','member'].includes(access.role)&&(access.settings.votingFrom!=='company'||[guest,visitor,'viewer'].includes(by.role))) throw new Refused(403,'voteRefused');
 if(access.closed) throw new Refused(409,'boardClosed');
 const changed=on
  ?await db.query('insert into plan_board.card_votes(company_id,board_id,card_id,person_id) values ($1,$2,$3,$4) on conflict do nothing returning person_id',[by.company,card.board,card.id,by.person])
  :await db.query('delete from plan_board.card_votes where card_id=$1 and person_id=$2 returning person_id',[card.id,by.person]);
 if(changed.length) await recordActivity(db,by,{...aboutCard(card),kind:on?'card.voted':'card.unvoted',...on?{after:{person:by.person}}:{before:{person:by.person}}});
 return cardRead(db,card.id);
}

/** @param {StoreFrame} frame */
export const cardActionsStore=({inCompany,pool})=>({

  /**
   * The copy request keys older than a day, deleted by the Add-on's own pass (#1814), one Company at a time: a key is
   * answered only for the day a retry may come.
   */
  async sweepCopyRequests() {
   const companies=(await pool.query('select company_id from plan_board.companies')).rows.map(row=>row.company_id);
   let swept=0;
   for(const company of companies) {
    try { swept+=(await inCompany({company},db=>db.query("delete from plan_board.copy_requests where made_at < now() - interval '1 day' returning 1"),{fenced:false})).length; }
    catch(error) { console.error(`Deleting old copy requests failed for a Company: ${/** @type {Error} */(error).message}`); }
   }
   return swept;
  },

  // ---------- the open card's actions (#1379) ----------

  /** copyOne, above, in a transaction of its own. */
  copyCard:(by,cardId,body)=>inCompany(by,db=>copyOne(db,by,cardId,body)),

  /**
   * A mirror of a Plan card, at a position of an open list of a board the person may change: it shows the card, live, to
   * whoever reads the card's board, and to nobody else. A mirror is not mirrored again: its card is.
   * @param {Asker} by @param {string} cardId @param {{board?:unknown,list?:unknown,position?:unknown}} body
   */
  mirrorCard:(by,cardId,body)=>inCompany(by,async db=>{
   // Both boards are locked before the mirror is read and made, in their ids' order as a card's move takes them (#1688):
   // a member taken off the card's board, or a change of its visibility, either comes first and wakes this new mirror,
   // or comes after and is read by it. The two never wait on each other in turn.
   const [found]=await db.query('select c.board_id as board from plan_board.cards c where c.id=$1 and c.company_id=$2',[idOf(cardId),by.company]);
   if(!found) throw notFound();
   const to=body.board===undefined||body.board===null?found.board:typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():null;
   if(!to) throw new Refused(400,'boardInvalid');
   for(const one of [...new Set([found.board,to])].sort()) await accessOf(db,by,one,{lock:true});
   const {source,board,list,position}=await placeFrom(db,by,cardId,body);
   if(source.mirror_of) throw new Refused(400,'mirrorCard');
   if(source.archived_at) throw notFound();
   const [made]=await db.query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,mirror_of,created_by) values ($1,$2,$3,null,$4,$5,$6) returning id`,
    [by.company,board,list,position,source.id,by.person]);
   const change=await recordActivity(db,by,{board,list,card:made.id,kind:'card.created',after:{list,position,mirrorOf:true}});
   const spreadOut=await spreadAfter(db,change,'cards',list);
   const [mirror]=await mirrored(db,by,[await cardRow(db,made.id)]);
   return spreadOut?{...mirror,spreadOut}:mirror;
  }),

  /** An archived Plan card deleted for good, as its board's activity says; its mirrors go with it. @param {Asker} by @param {string} cardId */
  deleteCard:(by,cardId)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId,{archived:true});
   // Written before the card goes, while its mirrors still name it, so their boards are told.
   await recordActivity(db,by,{...aboutCard(card),kind:'card.deleted',before:{name:card.name,number:card.number}});
   // Its attachments' files go with it, and those its Agents' comments handed (#1384), listed for gtmworks's worker to
   // delete from storage (#1375); its description images by their rows' own trigger (#1719).
   const files=await db.query(`select file from plan_board.attachments where card_id=$1 and file is not null union all
    select f.file from plan_board.comment_files f join plan_board.comments c on c.id=f.comment_id where c.card_id=$1`,[card.id]);
   await withdrawMentions(db,'card_id',card.id);
   await withdrawActs(db,'card_id',card.id);
   await db.query('delete from plan_board.cards where id=$1',[card.id]);
   await listDropped(db,by.company,files.map(one=>one.file));
   return {id:card.id};
  }),

  /**
   * Another open Plan card of the same board merged into this one: its members, labels and votes join this card's, its
   * dates come when this card has none, and it is archived, its entry naming the card it was merged into.
   * @param {Asker} by @param {string} cardId @param {{card?:unknown}} body
   */
  mergeCard:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   const otherId=typeof body.card==='string'&&uuid.test(body.card)?body.card.toLowerCase():null;
   const [other]=otherId?await db.query(`select c.id,c.name,c.list_id as list,c.start_at,c.due_at,c.mirror_of from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.board_id=$2 and c.archived_at is null and l.archived_at is null`,[otherId,card.board]):[];
   if(!other||other.id===card.id||other.mirror_of) throw new Refused(400,'cardInvalid');
   const members=(await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by)
    select company_id,board_id,$2,person_id,$3 from plan_board.card_members where card_id=$1 order by added_at,person_id on conflict do nothing returning person_id`,[other.id,card.id,by.person])).map(row=>row.person_id);
   const labels=(await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
    select company_id,board_id,$2,label_id from plan_board.card_labels where card_id=$1 on conflict do nothing returning label_id`,[other.id,card.id])).map(row=>row.label_id);
   await db.query(`insert into plan_board.card_votes(company_id,board_id,card_id,person_id,voted_at)
    select company_id,board_id,$2,person_id,voted_at from plan_board.card_votes where card_id=$1 on conflict do nothing`,[other.id,card.id]);
   const dates=!card.start_at&&!card.due_at&&Boolean(other.start_at||other.due_at);
   if(dates) await db.query(`update plan_board.cards c set start_at=o.start_at,due_at=o.due_at,complete=o.complete,repeat=o.repeat,repeat_zone=o.repeat_zone,reminder=o.reminder
    from plan_board.cards o where c.id=$1 and o.id=$2`,[card.id,other.id]);
   await db.query('update plan_board.cards set archived_at=now() where id=$1',[other.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.merged',after:{card:other.id,name:other.name,members,labels,dates}});
   await recordActivity(db,by,{board:card.board,list:other.list,card:other.id,kind:'card.archived',before:{archived:false},after:{archived:true,mergedInto:card.id}});
   return cardRead(db,card.id);
  }),

  /**
   * The person's vote on a Plan card given or taken back, when its board has Voting on (story 56): by its Members and
   * Admins, one vote each. @param {Asker} by @param {string} cardId @param {boolean} on
   */
  vote:(by,cardId,on)=>inCompany(by,db=>voteOn(db,by,cardId,on)),

  /**
   * A Plan card as its JSON export holds it (Share, story 53): its fields, its number, when it was added (`added`, which
   * Share's footer says, #2940), its board and list, its labels and members by name, whether it is archived, and its
   * board's activity about it, newest first. For whoever reads its board.
   * @param {Asker} by @param {string} cardId
   */
  card:(by,cardId)=>inCompany(by,async db=>{
   const [found]=await db.query(`select c.board_id as board,c.archived_at,c.created_at from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.company_id=$2 and l.archived_at is null`,[idOf(cardId),by.company]);
   if(!found) throw notFound();
   const board=await readBoard(db,by,found.board);
   const [card]=await mirrored(db,by,[await cardRow(db,idOf(cardId))]);
   const [list]=await db.query('select id,name from plan_board.lists where id=$1',[card.list]);
   const labels=await db.query(`select l.id,l.name,l.colour from plan_board.card_labels x join plan_board.labels l on l.id=x.label_id where x.card_id=$1 order by l.created_at,l.id`,[card.id]);
   // Its members who read its board now (#1698).
   const members=await db.query(`select m.person_id as id,coalesce(p.name,'') as name from plan_board.card_members m join plan_board.cards c on c.id=m.card_id
    join plan_board.people p on p.person_id=m.person_id and p.company_id=$2 where m.card_id=$1 and ${memberReads('c')} order by m.added_at,m.person_id`,[card.id,by.company]);
   const activity=await db.query(`select ${entryColumns} from plan_board.activity a where a.card_id=$1 and a.board_id=$2 order by a.id desc`,[card.id,board.id]);
   // Whether the person may change the card (a Member or Admin of its board): only then is it given its email address.
   const changes=board.role==='admin'||board.role==='member';
   return {...card,added:new Date(found.created_at).toISOString(),archived:Boolean(found.archived_at),board:{id:board.id,name:board.name},list,labels,members,activity:activity.map(entry=>voterShown({...entry,at:new Date(entry.at).toISOString()},board.settings,by.person)),changes};
  },{snapshot:true}),
});
