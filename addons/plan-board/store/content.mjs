import { uuid } from '../contract.mjs';
import { platformsOf } from '../public/platforms.mjs';
import { Refused } from '../refused.mjs';
import { accessOf, boardFor, idOf, lockedCard, notFound, readBoard, readCardFile } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { asRead, changedSince, channelOf, channelsFit, channelsNow, channelsOf, checkAttachments, lineOf, sameChannels, unsent } from './content-channels.mjs';
import { commentsGiven, commentsPlaced, commentsRead, commentsSince, sameComments } from './content-comments.mjs';
import { inPerson, readyWords, reasonsChosen, reasonsGiven, reasonsOf } from './content-reasons.mjs';
import { notSentOn } from './entering.mjs';
import { reviewerFrom, reviewerOf, reviews } from './reviewer.mjs';
import { aboutCard, iso } from './rows.mjs';

// A Plan card's finished content, answered by its board's reviewer one piece at a time (#5555). A board's Admin names one
// of its members the reviewer. The team, a person or a member Agent, submits a card: for each channel its name, its
// platform when it is said (#5837, ../public/platforms.mjs), the exact text and the card's pictures and videos in their order, and who checked it. The team
// writes them in the card's Content section (#5840, content-channels.mjs), before a submission too; each submission is a version of it, kept as submitted, and
// the reviewer gives it one answer: accepted, changes asked for, or the idea rejected. The answer is about the content
// alone: nothing here moves a card, sets a date or sends anything. A submission is changed content once the card's
// description or one of its attachments changes, which the database marks (migrations/0046_content.sql), or its section does.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {import('./content-channels.mjs').Channel} Channel */

const answers=Object.freeze(['accepted','changes','rejected']);
/** The most characters of who checked a piece, of a note and of why it is on hold, and the versions an Agent's tool reads; what a channel holds is content-channels.mjs's to say. */
const most=Object.freeze({checkedBy:200,note:4000,held:1000,versions:20});

/** Refuses anyone but the board's reviewer in their own session: no Agent, and no rule of theirs. @param {Connection} db @param {Asker} by @param {string} board */
async function reviewerAlone(db,by,board) {
 if(!inPerson(by)||(await reviewerOf(db,board))?.id!==by.person) throw new Refused(403,'contentReviewerOnly');
}

/** The attachments a submission holds, by their ids. @param {Connection} db @param {string} submission @returns {Promise<Map<string,{name:string,type:string}>>} */
const filesOf=async(db,submission)=>new Map((await db.query('select a.id,a.name,a.type from plan_board.attachments a join plan_board.content_submissions s on a.id=any(s.attachments) where s.id=$1',[submission])).map(row=>[row.id,row]));

/** Whether the submission `s` of the card `c`, in the list `l` of the board `b`, waits for an answer, in SQL: never one on hold (#5556). */
const waits=`(s.answer is null and s.withdrawn_at is null and s.changed_at is null and s.held_at is null and c.archived_at is null and l.archived_at is null and b.closed_at is null
 and not exists(select 1 from plan_board.content_submissions newer where newer.card_id=s.card_id and newer.version>s.version))`;
const submissionFrom=`plan_board.content_submissions s join plan_board.cards c on c.id=s.card_id join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id`;
/** The name of a person or an Agent the column `who` holds, in SQL. @param {string} who */
const nameOf=who=>`coalesce((select n.name from plan_board.people n where n.company_id=s.company_id and n.person_id=${who}),(select g.name from plan_board.agents g where g.company_id=s.company_id and g.agent_id=${who}))`;

/**
 * The submissions that wait for the person asking, on every board they review or on `board` alone, the oldest first, each
 * as its audience will see it, with when its card is due (#5837) and the comments of the version answered before it (#5839):
 * what every page that shows or counts them reads. An Agent has none. With `reviewer`, the
 * ones that wait for that person instead, whoever asks: Focus's section (store/focus.mjs), which shows a board's team the
 * same pieces, and so the same number, as its reviewer's feed.
 * @param {Connection} db @param {Asker} by @param {{board?:string,reviewer?:string}} [asked]
 */
export async function waitingContent(db,by,{board,reviewer}={}) {
 if(!by.person||(by.agent&&!reviewer)) return [];
 // ponytail: whole pieces even where only their number is shown; count in SQL once a reviewer holds hundreds.
 const rows=await db.query(`select s.id,s.version,s.channels,s.checked_by as "checkedBy",s.submitted_at as at,${nameOf('s.submitted_by')} as by,c.id as card,c.due_at as due,json_build_object('id',b.id,'name',b.name) as board,
   (select coalesce(json_agg(json_build_object('id',a.id,'name',a.name,'type',a.type,'file',a.file)),'[]') from plan_board.attachments a where a.id=any(s.attachments)) as files,
   (select json_build_object('version',o.version,'comments',o.comments,'channels',o.channels) from plan_board.content_submissions o where o.card_id=s.card_id and o.version<s.version and o.answer is not null order by o.version desc limit 1) as before
  from ${submissionFrom} join (select r.board_id from ${reviewerFrom} where r.company_id=$1 and r.person_id=$2) mine on mine.board_id=b.id
  where s.company_id=$1 and ($3::uuid is null or b.id=$3) and ${waits} order by s.submitted_at,s.id`,[by.company,reviewer??by.person,board??null]);
 return rows.map(({files,channels,at,due,before,...row})=>{
  const held=new Map(files.map((/** @type {{id:string}} */ file)=>[file.id,file]));
  return {...row,at:iso(at),due:iso(due),before:before?.comments?{version:before.version,comments:commentsSince(before.comments,channels,before.channels)}:null,channels:channels.map((/** @type {Channel} */ channel)=>({...channel,attachments:channel.attachments.map(id=>held.get(id))}))};
 });
}

/** What a board's page says of its content: its reviewer, how many pieces wait for the person asking, whether any was ever written or submitted on it, and the list its Admin named its schedule (#5556), which the page looks for among its open lists. @param {Connection} db @param {Asker} by @param {string} board */
export async function contentOnBoard(db,by,board) {
 const reviewer=by.role==='visitor'?null:await reviewerOf(db,board);
 const [{submitted,schedule}]=await db.query('select (exists(select 1 from plan_board.content_submissions s join plan_board.cards c on c.id=s.card_id where c.board_id=$1) or exists(select 1 from plan_board.content_channels x join plan_board.cards c on c.id=x.card_id where c.board_id=$1)) as submitted,(select b.schedule_list from plan_board.boards b where b.id=$1) as schedule',[board]);
 return {reviewer,submitted:Boolean(submitted),schedule:schedule??null,waiting:reviewer&&reviewer.id===by.person?(await waitingContent(db,by,{board})).length:0};
}

/** An answer's reasons in the words it was given with; one given before a board had a list of its own holds the ready-made ones' ids (#5838). @param {Connection} db @param {any} row @returns {string[]} */
const reasonWords=(db,row)=>row.reason_words??row.reasons.map((/** @type {string} */ id)=>readyWords(db,id)??id);
/** A submission's answer as it is read, or null. @param {Connection} db @param {any} row */
const answerOf=(db,row)=>row.answer?{answer:row.answer,reasons:reasonWords(db,row),note:row.note,comments:commentsRead(row.comments),by:{id:row.answered_by,name:row.answeredName},at:iso(row.answered_at)}:null;
/**
 * A card's submissions, the newest first, each with its version, what was submitted, and its answer or why it waits no
 * longer (`state`); `changed` says the card's content is not what that version holds any more.
 * @param {Connection} db @param {string} card @param {number|null} [limit] every one with null
 */
export async function submissionsOf(db,card,limit=most.versions) {
 const rows=await db.query(`select s.*,${nameOf('s.submitted_by')} as "submittedName",${nameOf('s.answered_by')} as "answeredName",${nameOf('s.held_by')} as "heldName",${waits} as waiting
  from ${submissionFrom} where s.card_id=$1 order by s.version desc limit $2`,[card,limit]);
 return rows.map((row,index)=>({id:row.id,version:row.version,channels:row.channels,checkedBy:row.checked_by,by:{id:row.submitted_by,name:row.submittedName},at:iso(row.submitted_at),
  state:row.answer??(row.withdrawn_at?'withdrawn':index?'replaced':row.held_at?'onHold':row.changed_at?'changed':row.waiting?'waiting':'held'),changed:row.changed_at!==null,allowed:row.allowed_at!==null,answer:answerOf(db,row),
  ...row.held_at?{hold:{reason:row.held_reason,by:{id:row.held_by,name:row.heldName},at:iso(row.held_at)}}:{}}));
}
/**
 * Where a board's open cards stand once they left the reviewer: `changes` asked for, `rejected`, or on `hold`, by each
 * card's newest submission that was not taken back, the newest first (#5556). A card submitted again is in none.
 * @param {Connection} db @param {string} board
 */
export async function onBoardNow(db,board) {
 const rows=await db.query(`select s.*,${nameOf('s.answered_by')} as "answeredName",${nameOf('s.held_by')} as "heldName" from ${submissionFrom}
  where b.id=$1 and c.archived_at is null and l.archived_at is null and s.withdrawn_at is null and (s.answer in ('changes','rejected') or s.held_at is not null)
   and not exists(select 1 from plan_board.content_submissions newer where newer.card_id=s.card_id and newer.version>s.version and newer.withdrawn_at is null)
  order by coalesce(s.answered_at,s.held_at) desc,s.id`,[board]);
 const answered=(/** @type {string} */ answer)=>rows.filter(row=>row.answer===answer).map(row=>({card:row.card_id,reasons:reasonWords(db,row),note:row.note,comments:row.comments?.length??0,allowed:row.allowed_at!==null,by:row.answeredName,at:iso(row.answered_at)}));
 return {changes:answered('changes'),rejected:answered('rejected'),hold:rows.filter(row=>row.held_at).map(row=>({card:row.card_id,reason:row.held_reason,by:row.heldName,at:iso(row.held_at)}))};
}
/** Why an answer no longer stands for a rule (`answerStands`): nothing went wrong, so the log warns of it and calls it no error. */
export const staleAnswers=Object.freeze(['answerReplaced','answerChanged']);
/**
 * Refuses a rule's run on an answer that no longer stands (#5657), read under the board's lock as the run acts: a newer
 * submission of the card is there (`answerReplaced`), or what was answered is not what the card holds any more
 * (`answerChanged`). @param {Connection} db @param {string} submission
 */
export async function answerStands(db,submission) {
 const [found]=await db.query(`select s.changed_at is not null as changed,exists(select 1 from plan_board.content_submissions newer where newer.card_id=s.card_id and newer.version>s.version) as replaced
  from plan_board.content_submissions s where s.id=$1`,[submission]);
 if(!found||found.replaced) throw new Refused(409,'answerReplaced');
 if(found.changed) throw new Refused(409,'answerChanged');
}
/** The channels of a card's Content section now, and whether they are not what its newest submission holds (`edited`): with none, whatever is written. @param {Connection} db @param {string} card @param {{channels:Channel[]}|undefined} newest */
async function sectionOf(db,card,newest) {
 const channels=await channelsNow(db,card);
 return {channels,edited:!sameChannels(channels,newest?.channels??[])};
}
/** What a card's page and an answer to its writes read: its section, every submission, and what the person asking may do with them now. @param {Connection} db @param {Asker} by @param {any} card its id, board and whether it is a mirror */
async function cardRead(db,by,card) {
 // ponytail: every version with its texts; read an older one as it is opened once a card has hundreds.
 const access=await accessOf(db,by,card.board), reviewer=await reviewerOf(db,card.board), submissions=await submissionsOf(db,card.id,null), [newest]=submissions, section=await sectionOf(db,card.id,newest);
 const team=!access.closed&&!card.archived_at&&!card.mirror_of&&(access.role==='admin'||access.role==='member');
 const rejected=newest?.state==='rejected'&&!newest.allowed;
 return {reviewer,...section,submissions,may:{write:team&&Boolean(reviewer||newest||section.channels.length),submit:team&&Boolean(reviewer)&&!rejected&&newest?.state!=='onHold',takeBack:team&&newest?.state==='waiting',hold:team&&newest?.state==='waiting',release:team&&newest?.state==='onHold',
  allow:rejected&&!access.closed&&!card.archived_at&&reviewer?.id===by.person&&!by.agent}};
}
/**
 * The section changed, in the write that changed it: what waits, or was answered, is not what the card holds any more, so
 * the newest submission is changed content, as it is once the description changes. An entry says which channel and how.
 * @param {Connection} db @param {Asker} by @param {any} card @param {string} channel @param {'added'|'changed'|'removed'} was
 */
async function sectionWritten(db,by,card,channel,was) {
 const [newest]=await submissionsOf(db,card.id,1);
 if(newest&&(await sectionOf(db,card.id,newest)).edited) await db.query('update plan_board.content_submissions set changed_at=now() where id=$1 and changed_at is null',[newest.id]);
 await recordActivity(db,by,{...aboutCard(card),kind:'card.content_written',after:{channel,was}});
}

/**
 * What a submission of a card would hold, `channels` and `checkedBy` as `body` says them, beside its newest submission; or
 * why there can be none now, as a Refused: a person's, an Agent's and a rule's (#5841) are held to the same.
 * @param {Connection} db @param {any} card @param {{channels?:unknown,opened?:unknown,checkedBy?:unknown}} body @param {string} [board] whose reviewer is asked, when the card is on its way to another
 */
async function toSubmit(db,card,body,board=card.board) {
 if(card.mirror_of) throw new Refused(400,'contentMirror');
 if(!await reviewerOf(db,board)) throw new Refused(409,'contentNoReviewer');
 const [newest]=await submissionsOf(db,card.id,1);
 if(newest?.state==='rejected'&&!newest.allowed) throw new Refused(409,'contentRejected');
 // A piece on hold is taken off it first (#5556), so no newer version sends it to the reviewer unseen.
 if(newest?.state==='onHold') throw new Refused(409,'contentOnHold');
 const now=await channelsNow(db,card.id), moved=Array.isArray(body.opened)?changedSince(body.opened.map(asRead),now):undefined;
 if(moved) throw new Refused(409,'contentUnsent',{channel:moved.name});
 const channels=channelsOf(body.channels??now), checkedBy=lineOf(body.checkedBy,most.checkedBy,'contentNotChecked');
 await checkAttachments(db,card.id,channels);
 const [unseen]=await unsent(db,card.id,now,newest?.channels??[],channels);
 if(unseen) throw new Refused(409,'contentUnsent',{channel:unseen.name});
 return {newest,channels,checkedBy};
}
/** A card's next version written, waiting for the reviewer from now on. A rule's is submitted by whoever moved the card or pressed (#5841), who then hears the answer; by its maker when a clock set it going. @param {Connection} db @param {Asker} by @param {any} card @param {{newest?:{version:number},channels:Channel[],checkedBy:string}} asked */
async function submittedNow(db,by,card,{newest,channels,checkedBy}) {
 const [made]=await db.query(`insert into plan_board.content_submissions(company_id,card_id,version,channels,attachments,checked_by,submitted_by) values ($1,$2,$3,$4::jsonb,$5,$6,$7) returning id,version`,
  [by.company,card.id,(newest?.version??0)+1,JSON.stringify(channels),[...new Set(channels.flatMap(one=>one.attachments))],checkedBy,by.rule&&by.acted||by.person]);
 await recordActivity(db,by,{...aboutCard(card),kind:'card.content_submitted',after:{submission:made.id,version:made.version,platforms:platformsOf(channels)}});
}
/** What a rule's "Send to review" answers when the card's content is with the reviewer already, or has their answer, letter for letter. */
export const sentAlready=Symbol('sent already');
/**
 * A rule's "Send to review" on a locked card (#5841): what its Content section holds is submitted as a person submits it,
 * so the same is missing or refused. The same content is one submission however often the card comes in, and an answer it
 * has stands: only content changed, taken back, or allowed again since is a new version. No rule answers (`reviewerAlone`).
 * `dry` submits nothing, and is refused where it would be. @param {Connection} db @param {Asker} by @param {any} card @param {string} checkedBy @param {{dry?:boolean,board?:string}} [how]
 */
export async function contentSent(db,by,card,checkedBy,{dry=false,board}={}) {
 const asked=await toSubmit(db,card,{checkedBy:[...checkedBy].slice(0,most.checkedBy).join('')},board), {newest}=asked;
 if(newest&&['waiting','accepted','changes'].includes(newest.state)&&!newest.changed&&sameChannels(newest.channels,asked.channels)) return sentAlready;
 if(!dry) await submittedNow(db,by,card,asked);
 return null;
}

/** An answer as an Agent's tool says it: one that asks for changes or rejects with no reason, note or comment says so in words, so an Agent never takes it for a read that lost them. @param {any} one */
const saidToAgent=one=>one.answer&&one.answer.answer!=='accepted'&&!one.answer.note&&!one.answer.reasons.length&&!one.answer.comments.length?{...one,answer:{...one.answer,said:'The reviewer gave no reason.'}}:one;
/**
 * A card's content as an Agent's tool reads it: the board's reviewer, the channels of its Content section now, whether
 * they are not what was last submitted (`edited`), and the card's submissions with their answers, the
 * newest whole and the ones before it without their texts. Null on a card with no content, on a board with no reviewer.
 * @param {Connection} db @param {string} board @param {string} card
 */
export async function contentForAgent(db,board,card) {
 const reviewer=await reviewerOf(db,board), submissions=await submissionsOf(db,card), section=await sectionOf(db,card,submissions[0]);
 return reviewer||submissions.length||section.channels.length?{reviewer,...section,submissions:submissions.map(saidToAgent).map(({channels,...one},index)=>index?one:{...one,channels})}:null;
}

/**
 * A board's reviewer named, or none (`asked` null), the board locked and its Admin let through by the caller; answers
 * whether that changes who it is. @param {Connection} db @param {Asker} by @param {string} board @param {unknown} asked
 */
export async function reviewerNamed(db,by,board,asked) {
 const [had]=await db.query('select person_id as person from plan_board.content_reviewers where board_id=$1',[board]);
 const person=asked===null?null:typeof asked==='string'&&uuid.test(asked)?asked.toLowerCase():undefined;
 if(person===undefined) throw new Refused(400,'contentReviewerInvalid');
 if((had?.person??null)===person) return false;
 if(person===null) await db.query('delete from plan_board.content_reviewers where board_id=$1',[board]);
 else {
  const [may]=await db.query(`select 1 from plan_board.members m join plan_board.people p on p.person_id=m.person_id and p.company_id=$3 where m.board_id=$1 and m.person_id=$2 and ${reviews}`,[board,person,by.company]);
  if(!may) throw new Refused(400,'contentReviewerInvalid');
  await db.query(`insert into plan_board.content_reviewers(board_id,company_id,person_id,named_by) values ($1,$2,$3,$4)
   on conflict (board_id) do update set person_id=excluded.person_id,named_by=excluded.named_by,named_at=now()`,[board,by.company,person,by.person]);
 }
 await recordActivity(db,by,{board,kind:'board.content_reviewer',before:{person:had?.person??null},after:{person}});
 return true;
}

/** @param {StoreFrame} frame */
export const contentStore=({inCompany})=>({

  /**
   * The board's reviewer named, or none (`person` null), by its Admin: one of its members who is a person and works on it,
   * so no Agent, Observer, Guest or Company Viewer. @param {Asker} by @param {string} boardId @param {{person?:unknown}} body
   */
  setContentReviewer:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await boardFor(db,by,boardId,'admin'), changes=await reviewerNamed(db,by,board.id,body.person);
   // How many changes of the board it made, which the page that asked waits for on its socket (page/board.js write).
   return {...await contentOnBoard(db,by,board.id),entries:changes?1:0};
  }),

  /** The pieces of a board that wait for the person asking, its reviewer alone, the cards its rules were to send and did not (#5841), and the reasons they may choose. @param {Asker} by @param {string} boardId */
  contentToAnswer:(by,boardId)=>inCompany(by,async db=>{
   const board=await readBoard(db,by,boardId);
   await reviewerAlone(db,by,board.id);
   return {waiting:await waitingContent(db,by,{board:board.id}),unsent:await notSentOn(db,by,board.id),reasons:await reasonsOf(db,board.id)};
  },{snapshot:true}),

  /** A card's submissions and their answers, for whoever signed in reads the card. @param {Asker} by @param {string} cardId */
  cardContent:(by,cardId)=>inCompany(by,async db=>{
   const [card]=await db.query('select id,board_id as board,mirror_of,archived_at from plan_board.cards where id=$1 and company_id=$2',[idOf(cardId),by.company]);
   if(!card) throw notFound();
   await readCardFile(db,by,card.id);
   return cardRead(db,by,card);
  },{snapshot:true}),

  /**
   * A channel added to a card's Content section (#5840), by a Member or a member Agent, before a submission or after one:
   * its name, and its platform, text and files when it has them. @param {Asker} by @param {string} cardId @param {Record<string,unknown>} body
   */
  addChannel:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'contentMirror');
   const now=await channelsNow(db,card.id);
   if(!now.length&&!await reviewerOf(db,card.board)&&!(await submissionsOf(db,card.id,1)).length) throw new Refused(409,'contentNoReviewer');
   const made=channelOf(body,{unfinished:true});
   channelsFit([...now,made]);
   await checkAttachments(db,card.id,[made]);
   await db.query(`insert into plan_board.content_channels(company_id,card_id,name,platform,text,attachments,position)
    select $1,$2,$3,$4,$5,$6,coalesce(max(position),0)+1 from plan_board.content_channels where card_id=$2`,[by.company,card.id,made.name,made.platform??null,made.text,made.attachments]);
   await sectionWritten(db,by,card,made.name,'added');
   return cardRead(db,by,card);
  }),

  /**
   * One channel of a card's Content section changed: what of its name, platform, text and files the body names, or the
   * whole channel taken away with `remove`. The write names in `opened` the channel as its writer read it, whole, so nobody writes over
   * words or files they have not seen: a channel that says otherwise by now is refused with what it says (`now`). A file taken out
   * stays the card's, and every version that holds it keeps it.
   * @param {Asker} by @param {string} cardId @param {string} channelId @param {Record<string,unknown>} body
   */
  changeChannel:(by,cardId,channelId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const now=await channelsNow(db,card.id), had=now.find(one=>one.id===idOf(channelId)), opened=asRead(body.opened);
   if(!had) throw new Refused(409,'contentChannelGone');
   const fields=/** @type {const} */(['name','platform','text','attachments']);
   if(!sameChannels([opened],[had])) throw new Refused(409,'contentChannelChanged',{channel:had.name,now:had});
   if(body.remove===true) {
    await db.query('delete from plan_board.content_channels where id=$1',[had.id]);
    await sectionWritten(db,by,card,had.name,'removed');
    return cardRead(db,by,card);
   }
   const made=channelOf(Object.fromEntries(fields.map(field=>[field,body[field]===undefined?had[field]:body[field]])),{unfinished:true});
   channelsFit(now.map(one=>one===had?made:one));
   await checkAttachments(db,card.id,[made]);
   if(!sameChannels([made],[had])) {
    await db.query('update plan_board.content_channels set name=$2,platform=$3,text=$4,attachments=$5 where id=$1',[had.id,made.name,made.platform??null,made.text,made.attachments]);
    await sectionWritten(db,by,card,made.name,'changed');
   }
   return cardRead(db,by,card);
  }),

  /**
   * A card's content submitted to its board's reviewer, by a Member or a member Agent: `channels`, each with its name, its
   * platform when it has one, its exact text and the ids of the card's pictures and MP4 videos in their order, and `checkedBy`, who checked the piece.
   * With no `channels`, what the card's Content section holds; with them, the section says the same from then on, and one
   * that holds words no submission has is refused, so nobody's writing is lost to a submission that never saw it (#5840). It takes the place of one that waits; the same content sent again while it waits is the one already there.
   * A page that submits the section names in `opened` the channels its person read: changed, added or removed since, they are refused the same way.
   * @param {Asker} by @param {string} cardId @param {{channels?:unknown,opened?:unknown,checkedBy?:unknown}} body
   */
  submitContent:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const asked=await toSubmit(db,card,body);
   const repeated=asked.newest?.state==='waiting'&&asked.newest.checkedBy===asked.checkedBy&&sameChannels(asked.newest.channels,asked.channels);
   if(!repeated) await submittedNow(db,by,card,asked);
   return {...await cardRead(db,by,card),repeated};
  }),

  /** The submission of a card that waits, taken back by the team. @param {Asker} by @param {string} cardId */
  takeBackContent:(by,cardId)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const [newest]=await submissionsOf(db,card.id,1);
   if(newest?.state!=='waiting') throw new Refused(409,'contentNotWaiting');
   await db.query('update plan_board.content_submissions set withdrawn_by=$2,withdrawn_at=now() where id=$1',[newest.id,by.person]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.content_withdrawn',after:{submission:newest.id,version:newest.version}});
   return cardRead(db,by,card);
  }),

  /**
   * The submission of a card that waits, put on hold with a reason by the team, a person or a member Agent (#5556): it
   * leaves the reviewer's feed and count, and is no answer. On hold already, its reason is what is said now.
   * @param {Asker} by @param {string} cardId @param {{reason?:unknown}} body
   */
  holdContent:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const [newest]=await submissionsOf(db,card.id,1);
   if(newest?.state!=='waiting'&&newest?.state!=='onHold') throw new Refused(409,'contentNotWaiting');
   const reason=lineOf(body.reason,most.held,'contentHoldReason');
   if(newest.hold?.reason!==reason) {
    await db.query('update plan_board.content_submissions set held_by=$2,held_at=now(),held_reason=$3 where id=$1',[newest.id,by.person,reason]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.content_held',after:{submission:newest.id,version:newest.version,reason}});
   }
   return cardRead(db,by,card);
  }),

  /** A card taken off hold by the team: it waits again, unless its content changed meanwhile. Not on hold, nothing changes. @param {Asker} by @param {string} cardId */
  releaseContent:(by,cardId)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const [newest]=await submissionsOf(db,card.id,1);
   if(newest?.state==='onHold') {
    await db.query('update plan_board.content_submissions set held_by=null,held_at=null,held_reason=null where id=$1',[newest.id]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.content_released',after:{submission:newest.id,version:newest.version}});
   }
   return cardRead(db,by,card);
  }),

  /** A rejected card allowed to be submitted again, by the board's reviewer. @param {Asker} by @param {string} cardId */
  allowContent:(by,cardId)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId,{may:'read'});
   await reviewerAlone(db,by,card.board);
   if((await accessOf(db,by,card.board)).closed) throw new Refused(409,'boardClosed');
   const [newest]=await submissionsOf(db,card.id,1);
   if(newest?.state!=='rejected') throw new Refused(409,'contentNotRejected');
   if(!newest.allowed) {
    await db.query('update plan_board.content_submissions set allowed_by=$2,allowed_at=now() where id=$1',[newest.id,by.person]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.content_allowed',after:{submission:newest.id,version:newest.version}});
   }
   return cardRead(db,by,card);
  }),

  /**
   * The reviewer's answer to one submission, by its own id: `accepted`, `changes` or `rejected`, the last two with
   * reasons of the board's list (#5838), and any with a note and comments on its parts (#5839), all of them optional. A
   * reason that is not on the list as the reviewer saw it, or a comment on what the submission does not hold, refuses the whole.
   * Who answers and whether it still waits are read once its board is locked, as every change of the card is, so an
   * answer is never given to content that changed meanwhile and two windows keep one. The same answer sent again is the
   * one kept. It answers what waits next. @param {Asker} by @param {string} submissionId @param {{answer?:unknown,reasons?:unknown,note?:unknown}} body
   */
  answerContent:(by,submissionId,body)=>inCompany(by,async db=>{
   const read=async()=>(await db.query(`select s.id,s.version,s.answer,s.reasons,s.reason_words,s.note,s.comments,s.channels,s.answered_by,c.board_id as board,c.list_id as list,c.name,c.id as card,${waits} as waiting from ${submissionFrom} where s.id=$1 and s.company_id=$2`,[idOf(submissionId),by.company]))[0];
   const found=await read();
   if(!found) throw notFound();
   const access=await accessOf(db,by,found.board,{lock:true});
   if(!access.reads) throw notFound();
   await reviewerAlone(db,by,access.id);
   const answer=body.answer, note=typeof body.note==='string'&&body.note.trim()?body.note:null;
   if(typeof answer!=='string'||!answers.includes(answer)||(body.note!==undefined&&body.note!==null&&typeof body.note!=='string')) throw new Refused(400,'contentAnswerInvalid');
   const given=reasonsGiven(body.reasons), comments=commentsGiven(body.comments);
   if(answer==='accepted'&&given.length) throw new Refused(400,'contentAnswerInvalid');
   if(note&&([...note].length>most.note||note.includes('\0'))) throw new Refused(400,'contentNoteTooLong');
   const now=await read();
   if(!now||now.board!==access.id) throw new Refused(409,'contentChanged');
   const again=now.answer===answer&&now.answered_by===by.person&&now.note===note&&sameComments(now.comments??[],comments)
    &&now.reasons.length===given.length&&given.every(one=>{ const at=now.reasons.indexOf(one.id); return at>=0&&(!one.words||!now.reason_words||now.reason_words[at]===one.words); });
   if(!again) {
    if(!now.waiting) throw new Refused(409,'contentChanged');
    const chosen=await reasonsChosen(db,now.board,given), placed=comments.length?commentsPlaced(comments,now.channels,await filesOf(db,now.id)):null;
    await db.query('update plan_board.content_submissions set answer=$2,reasons=$3,reason_words=$4,note=$5,comments=$6::jsonb,answered_by=$7,answered_at=now() where id=$1',
     [now.id,answer,chosen.map(one=>one.id),chosen.map(one=>one.words),note,placed&&JSON.stringify(placed),by.person]);
    await recordActivity(db,by,{board:now.board,list:now.list,card:now.card,kind:'card.content_answered',after:{submission:now.id,version:now.version,answer}});
   }
   return {submission:now.id,version:now.version,answer,repeated:again,waiting:await waitingContent(db,by,{board:access.id}),reasons:await reasonsOf(db,access.id)};
  }),
});
