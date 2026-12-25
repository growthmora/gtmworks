import { randomBytes } from 'node:crypto';
import { uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { cardWords } from '../public/card-words.mjs';
import { boardFor, idOf, lockedBoard, lockedCard, notFound, readBoard, readsBoardOf } from './access.mjs';
import { fileAttached } from './attachments.mjs';
import { addOne, changeOne, memberOn } from './cards.mjs';
import { commentOne } from './comments.mjs';
import { labelOn } from './labels.mjs';
import { emailEventKinds, emailsKind, inOneOrder, noteColumns, noteFrom, noteOf, stillReads } from './notifications.mjs';

// The Plan board's email (#1396, spec #1365 stories 90 and 98, #1701).
//
// Email out. Each person chooses how often they are sent their notifications by email: never, periodically (all that
// came since in one email, the first of them waiting at most `period`, about an hour, and none past the due date it reminds of) or instantly (each within moments);
// and of which events (store/notifications.mjs emailEventKinds, as the REA reading records them, and mentions). A person with
// no choice yet is sent them periodically, of every event. A notification is marked to be sent when it is made
// (store/notifications.mjs), while the install sends email; it is sent while it is still unread, its person still reads
// its board and is still emailed its event, and is not sent once read, once its board is no longer theirs to read, once
// that event is no longer emailed to them, or a day late. The sending itself is ../mail-out.mjs's.
//
// Email in. Each person has their own address for each board they may add Plan cards to: a message sent to it is a
// card in the list and at the place (top or bottom) they chose, named by its subject and described by its text, made by
// them. It is taken only from their own email address: a message from anyone else to it is refused, and nothing is
// written. Each person also has their own address for each Plan card (routes/card-actions.mjs cardEmail): a message sent
// to it from their own email is a comment by them on the card, when they may comment on it; anyone else's is refused.
// A refused message is dropped (app.mjs). The gate passes each message on (contract.mjs). A message's key is kept with
// the card or comment it made, at the address it was sent to, so a handover the mail service tries again writes nothing
// and answers the first answer (#1840).
//
// A message's files (#1834) are the card's attachments, or the attachments of the card a comment is emailed into, each
// stored by the gate in the address's Company first and attached as an upload is, as the sender, in the transaction that
// makes the card or comment. A comment's sender who may not change the card has the comment taken without its files. A
// card's subject names, with `@`, people of the board put on it and, with `#`, its labels (../public/card-words.mjs).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Note} Note */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** How often a person is sent their notifications by email. */
const frequencies=Object.freeze(/** @type {const} */(['never','periodically','instantly']));
/** The events a person chooses whether they are emailed of (store/notifications.mjs emailEventKinds). */
const emailEvents=Object.freeze(Object.keys(emailEventKinds));
/** Where a card emailed into a board lands in its list. */
const places=Object.freeze(['top','bottom']);
/** A board address's secret part: 24 letters and digits of base32 (120 bits), lower case. */
const tokenPattern=/^[a-z2-7]{24}$/;
const newToken=()=>[...randomBytes(24)].map(byte=>'abcdefghijklmnopqrstuvwxyz234567'[byte&31]).join('');
/** A message's subject as a card's name when it has none: the first line of its text. @param {string} subject @param {string} text */
const cardName=(subject,text)=>(subject.replace(/^(?:(?:re|fwd?|aw|wg|رد|إعادة توجيه)\s*:\s*)+/i,'').trim()||text.split('\n').find(line=>line.trim())?.trim()||'').slice(0,16384);
/**
 * The address a message's key is kept under (#1840): a board address's token, or a card address's card and person, so
 * the same message to two addresses is two messages.
 * @param {{token?:string,card?:string,person?:string}} to
 */
const keyAddress=to=>to.token??`${to.card}:${to.person}`;
/**
 * A message's key at one address, taken for this transaction, or the answer of the handover that took it first (#1840).
 * @param {import('./frame.mjs').Connection} db @param {string} company @param {string} address @param {string} key
 * @returns {Promise<{card:string,comment?:string}|null>} the first answer, or null when this handover took the key
 */
async function takeKey(db,company,address,key) {
 for(;;) {
  const [taken]=await db.query(`insert into plan_board.emailed_in(company_id,address,key) values ($1,$2,$3)
   on conflict (company_id,address,key) do nothing returning address`,[company,address,key]);
  if(taken) return null;
  const [first]=await db.query('select card_id as card,comment_id as comment from plan_board.emailed_in where company_id=$1 and address=$2 and key=$3',[company,address,key]);
  // Its card or comment may have been deleted since, taking the key with it: this is a new handover then.
  if(first) return first.comment?{card:first.card,comment:first.comment}:{card:first.card};
 }
}
/**
 * Names on the key this handover took, the card or comment it made (#1840).
 * @param {import('./frame.mjs').Connection} db @param {string} company @param {string} address @param {string} key
 * @param {{card:string,comment?:string}} made
 */
const keepKey=(db,company,address,key,made)=>db.query('update plan_board.emailed_in set card_id=$4,comment_id=$5 where company_id=$1 and address=$2 and key=$3',
 [company,address,key,made.card,made.comment??null]);

/**
 * What a sender emailed in, written as them; refused as a sender the address does not take (422 unknownSender) when they
 * no longer read the board or may not add cards to it or comment on the card. @template T @param {()=>Promise<T>} work
 */
async function takenAs(work) {
 try { return await work(); }
 catch(error) {
  if(error instanceof Refused&&(error.status===403||error.status===404)) throw new Refused(422,'unknownSender');
  throw error;
 }
}
/** A file the gate stored of a message, by its name in the message. @typedef {{stored:import('./copies.mjs').Stored,name:string}} MailFile */
/**
 * A message's files attached to a locked card, as its sender's uploads (store/attachments.mjs fileAttached).
 * @param {import('./frame.mjs').Connection} db @param {Asker} by @param {any} card @param {MailFile[]} files
 */
async function filesOn(db,by,card,files) {
 for(const {stored,name} of files) await fileAttached(db,by,card,stored,name);
}
/**
 * A person's way of being told by email, as their row says, or the default.
 * @param {import('./frame.mjs').Connection} db @param {Asker} by
 */
async function settingsOf(db,by) {
 const [row]=await db.query('select frequency,events from plan_board.email_settings where company_id=$1 and person_id=$2',[by.company,by.person]);
 return {frequency:row?.frequency??'periodically',events:row?.events??[...emailEvents]};
}

/**
 * A person's own address for emailing Plan cards into a board, made the first time it is asked
 * for, with the place a new one lands in (`startsAt`), and changed as `change` says: a new token, which the old one
 * no longer reaches, a list and a place. @param {import('./frame.mjs').Connection} db @param {Asker} by @param {string} board
 * @param {{renew?:boolean,list?:unknown,position?:unknown}} change @param {'top'|'bottom'} startsAt
 */
export async function addressOn(db,by,board,change,startsAt) {
 await db.query(`insert into plan_board.board_emails(company_id,board_id,person_id,token,position) values ($1,$2,$3,$4,$5) on conflict (board_id,person_id) do nothing`,
  [by.company,board,by.person,newToken(),startsAt]);
 const [row]=await db.query(`update plan_board.board_emails set token=case when $3 then $4 else token end,
  list_id=case when $5 then $6::uuid else list_id end,position=coalesce($7,position)
  where board_id=$1 and person_id=$2 returning token,list_id as list,position`,
 [board,by.person,Boolean(change.renew),newToken(),change.list!==undefined,typeof change.list==='string'?change.list.toLowerCase():null,change.position??null]);
 return {token:row.token,list:row.list,position:row.position};
}

/**
 * Whether a reminder still says what is so (#4252): an email may go an hour after it came, and its card or item was done,
 * its due date moved, or the card put away meanwhile. Any other notification is of what someone did, and stays so.
 */
const stillToDo=`(n.kind not in ('dueSoon','itemDueSoon') or exists(select 1 from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
 where c.id=n.card_id and not c.complete and c.archived_at is null and l.archived_at is null and b.closed_at is null and case when n.kind='dueSoon'
  then date_trunc('milliseconds',c.due_at)=(n.about->>'due')::timestamptz
  else exists(select 1 from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id
   where k.card_id=c.id and not i.checked and date_trunc('milliseconds',i.due_at)=(n.about->>'due')::timestamptz) end))`;

/** @param {StoreFrame} frame */
export const emailStore=({inCompany,pool,mailing,mail})=>({

  /**
   * Sends one email to a person, while the install sends email. @param {string} to
   * @param {{subject:string,text:string}} message
   */
  mailPerson:async(to,message)=>{
   if(!mail) throw new Refused(404,'noEmail');
   await mail(to,message);
  },

  /**
   * How often the person is sent their notifications by email and of which events, and whether the install sends email
   * at all (until it does, nothing of it is offered). @param {Asker} by
   */
  emailSettings:by=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   return {sending:mailing,...await settingsOf(db,by)};
  },{snapshot:true}),
  /**
   * The person's choice of how often and of which events: their notifications still to be sent that the choice no longer
   * sends are not sent. @param {Asker} by @param {{frequency?:unknown,events?:unknown}} body
   */
  setEmailSettings:(by,body)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   if(!mailing) throw new Refused(404,'noEmail');
   const now=await settingsOf(db,by);
   const frequency=body.frequency===undefined?now.frequency:frequencies.includes(/** @type {any} */(body.frequency))?body.frequency:(()=>{ throw new Refused(400,'frequencyInvalid'); })();
   const events=body.events===undefined?now.events:Array.isArray(body.events)&&body.events.every(event=>emailEvents.includes(event))
    ?emailEvents.filter(event=>/** @type {unknown[]} */(body.events).includes(event)):(()=>{ throw new Refused(400,'eventsInvalid'); })();
   await db.query(`insert into plan_board.email_settings(company_id,person_id,frequency,events) values ($1,$2,$3,$4)
    on conflict (company_id,person_id) do update set frequency=excluded.frequency,events=excluded.events,changed_at=now()`,[by.company,by.person,frequency,events]);
   // Those of an event no longer chosen, or every one when they are emailed none.
   const dropped=emailEvents.filter(event=>!events.includes(event)).flatMap(event=>emailEventKinds[/** @type {keyof typeof emailEventKinds} */(event)]);
   await db.query(`update plan_board.notifications set mail_pending=false where ${inOneOrder('n.company_id=$1 and n.person_id=$2 and n.mail_pending and ($3 or n.kind=any($4::text[]))')}`,
    [by.company,by.person,frequency==='never',dropped]);
   return {sending:mailing,frequency,events};
  }),

  // ---------- a person's address for emailing cards into a board ----------

  /**
   * The person's own address for emailing Plan cards into the board, made the first time it is asked for, with the list
   * and place they land in: its secret part (`token`), which the routes write at the install's receiving domain. For a
   * Member or an Admin of the board, who add cards to it.
   * @param {Asker} by @param {string} boardId @param {{renew?:boolean,list?:unknown,position?:unknown}} [change]
   */
  boardEmail:(by,boardId,change={})=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const board=await boardFor(db,by,boardId,'member');
   if(change.list!==undefined&&change.list!==null&&(typeof change.list!=='string'||!uuid.test(change.list))) throw new Refused(400,'listInvalid');
   if(change.position!==undefined&&!places.includes(/** @type {any} */(change.position))) throw new Refused(400,'positionInvalid');
   if(typeof change.list==='string'&&!(await db.query('select 1 from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[change.list.toLowerCase(),board.id])).length) throw new Refused(400,'listInvalid');
   return addressOn(db,by,board.id,change,'bottom');
  }),

  // ---------- email in ----------

  /**
   * Who an address is and the Company it is in: a board's address (its secret part, `token`), or a person's address for a
   * Plan card (the card's id and theirs). Each Company is asked in turn, as the address names none. Refused (404
   * noSuchAddress) for an address that is nobody's, and (422 unknownSender) for a message from anyone but its person.
   * @param {{token?:string,card?:string,person?:string}} to @param {{from:string}} message
   * @returns {Promise<{company:string,by:Asker,board?:{board:string,list:string|null,position:string},card?:string}>}
   */
  async addressOf(to,message) {
   const companies=(await pool.query('select company_id from plan_board.companies')).rows.map(row=>/** @type {string} */(row.company_id));
   if(to.token&&tokenPattern.test(to.token)) {
    for(const company of companies) {
     const [found]=await inCompany({company},db=>db.query(`select e.board_id as board,e.list_id as list,e.position,p.person_id as person,p.role,p.email
      from plan_board.board_emails e join plan_board.people p on p.company_id=e.company_id and p.person_id=e.person_id where e.token=$1`,[to.token]),{snapshot:true});
     if(!found) continue;
     // Only from the address's own person: anyone else's message to it is refused.
     if(!found.email||found.email!==message.from.toLowerCase()) throw new Refused(422,'unknownSender');
     return {company,by:{person:found.person,company,role:found.role,onSince:null},board:{board:found.board,list:found.list,position:found.position}};
    }
   }
   const card=to.card&&uuid.test(to.card)?to.card.toLowerCase():null, person=to.person&&uuid.test(to.person)?to.person.toLowerCase():null;
   if(card&&person) {
    for(const company of companies) {
     const [found]=await inCompany({company},db=>db.query(`select c.id,p.person_id as person,p.role,p.email from plan_board.cards c
      left join plan_board.people p on p.company_id=c.company_id and p.person_id=$2 where c.id=$1`,[card,person]),{snapshot:true});
     if(!found) continue;
     // Only from the address's own person, while they are of the Company: anyone else's message to it is refused.
     if(!found.person||!found.email||found.email!==message.from.toLowerCase()) throw new Refused(422,'unknownSender');
     return {company,by:{person:found.person,company,role:found.role,onSince:null},card};
    }
   }
   throw new Refused(404,'noSuchAddress');
  },

  /**
   * The Company and the one address a message would be written at (#1834): the gate stores the message's files in that
   * Company's folder before handing the message over, and the Add-on takes it at that address alone. Refused as
   * `emailIn` refuses an address or a sender.
   * @param {{token?:string,card?:string,person?:string}} to @param {{from:string}} message
   */
  async emailWhere(to,message) {
   const found=await this.addressOf(to,message);
   return {company:found.company,to};
  },

  /**
   * A message emailed to a board's address (its secret part, `token`) or to a Plan card's (its id): a card in the
   * person's chosen list and place, its subject's `@` people and `#` labels on it, or a person's address for a card (its
   * id and theirs): a comment by them on the card. Its files the gate stored are the card's attachments (#1834). Refused
   * (404 noSuchAddress) for an address that is nobody's, and (422 unknownSender) for a sender it does not take; nothing
   * is written then. A message handed over again, whose key is already kept at that address, writes nothing and answers
   * what the first handover wrote (#1840).
   * @param {{token?:string,card?:string,person?:string}} to
   * @param {{from:string,subject:string,text:string,key:string,files?:MailFile[]}} message
   * @returns {Promise<{card:string}|{comment:string,card:string}>}
   */
  async emailIn(to,message) {
   const {by,board:found,card}=await this.addressOf(to,message);
   const files=message.files??[];
   const address=keyAddress(to);
   if(found) return takenAs(()=>inCompany(by,async db=>{
    // The message's key, taken before the board is locked: a handover tried again answers the first card, even once the
    // board is closed, and it writes nothing (#1840).
    const first=await takeKey(db,by.company,address,message.key);
    if(first) return {card:first.card};
    // The address's board is locked first, as every change of a list locks its board before the list (store/lists.mjs):
    // no list moves off it until the card is made (#1836).
    await lockedBoard(db,by,found.board);
    // Their list while it is open on the board, or else the board's first open list.
    const [list]=await db.query(`select id from plan_board.lists where board_id=$1 and archived_at is null order by (id=$2::uuid) desc nulls last,position limit 1`,
     [found.board,found.list]);
    if(!list) throw new Refused(422,'noList');
    // The people who may be on its cards, and its labels, as the subject may name them.
    const people=await db.query(`select p.person_id as id,p.email,p.name from plan_board.people p
     where exists(select 1 from plan_board.members m where m.board_id=$1 and m.company_id=p.company_id and m.person_id=p.person_id) and ${readsBoardOf('$1')}`,[found.board]);
    const labels=await db.query('select id,name,colour from plan_board.labels where board_id=$1 order by created_at,id',[found.board]);
    const said=cardWords(message.subject,{people,labels});
    const name=cardName(said.name,message.text);
    if(!name) throw new Refused(422,'nameNeeded');
    const made=await addOne(db,by,list.id,{name,at:found.position==='top'?'top':'end'},{emailed:true});
    if(message.text) await changeOne(db,by,made.id,{description:message.text});
    for(const person of said.people) await memberOn(db,by,made.id,{person});
    for(const label of said.labels) await labelOn(db,by,made.id,{label});
    if(files.length) await filesOn(db,by,await lockedCard(db,by,made.id),files);
    await keepKey(db,by.company,address,message.key,{card:made.id});
    return {card:made.id};
   }));
   return takenAs(()=>inCompany(by,async db=>{
    // The message's key first, before its files and its comment: a handover tried again writes neither of them (#1840).
    const first=await takeKey(db,by.company,address,message.key);
    if(first) return first;
    // Its files first, in a savepoint: only while its sender may change the card, as an upload; else they are left out
    // and the comment is taken alone. A message that wrote nothing names the files it brought, since a comment needs words.
    /** @type {string[]} */
    const attached=[];
    if(files.length) {
     await db.query('savepoint email_files');
     try {
      await filesOn(db,by,await lockedCard(db,by,/** @type {string} */(card)),files);
      attached.push(...files.map(one=>one.name));
      await db.query('release savepoint email_files');
     } catch(error) {
      if(!(error instanceof Refused)||(error.status!==403&&error.status!==404)) throw error;
      await db.query('rollback to savepoint email_files');
     }
    }
    const comment=(await commentOne(db,by,/** @type {string} */(card),{body:message.text||attached.join('\n')})).id;
    await keepKey(db,by.company,address,message.key,{card:/** @type {string} */(card),comment});
    return {comment,card:/** @type {string} */(card)};
   }));
  },

  // ---------- email out ----------

  /**
   * The emails due now (../mail-out.mjs), for each Company the Plan board is on for (#1798): each person's notifications
   * still to be sent, unread, of a board they still read and of an event they are still emailed, that are due — instantly,
   * or periodically once the first of them is `period` old, or at once with a reminder of a due
   * date nearer than that (#4192) — with the person's address and the Company's
   * address. A notification read, of a board no longer theirs to read, of a person with no address, of an event they are
   * no longer emailed, or a day old is not sent, and is no longer to be; nor is a reminder whose card or item is done, moved to another date or put away since.
   * @param {{period:number}} options milliseconds
   * @returns {Promise<Array<{company:string,slug:string,person:string,email:string,guest:boolean,notes:Note[]}>>}
   */
  async mailDue({period}) {
   if(!mailing) return [];
   const companies=(await pool.query('select c.company_id from plan_board.companies c where public.plan_board_on(c.company_id,null)')).rows.map(row=>/** @type {string} */(row.company_id));
   /** @type {Array<{company:string,slug:string,person:string,email:string,guest:boolean,notes:Note[]}>} */
   const due=[];
   for(const company of companies) {
    try {
     due.push(...await inCompany({company},async db=>{
      await db.query(`update plan_board.notifications set mail_pending=false where ${inOneOrder(`n.company_id=$1 and n.mail_pending
       and (n.read_at is not null or n.made_at<now()-interval '1 day' or not ${stillReads} or not ${emailsKind} or not ${stillToDo}
        or not exists(select 1 from plan_board.people p where p.company_id=n.company_id and p.person_id=n.person_id and p.email is not null))`)}`,[company]);
      const rows=await db.query(`select ${noteColumns},p.email,p.role='guest' as guest from ${noteFrom}
       join plan_board.people p on p.company_id=n.company_id and p.person_id=n.person_id
       left join plan_board.email_settings s on s.company_id=n.company_id and s.person_id=n.person_id
       where n.company_id=$1 and n.mail_pending and (coalesce(s.frequency,'periodically')='instantly'
        or (select min(m.made_at) from plan_board.notifications m where m.company_id=n.company_id and m.person_id=n.person_id and m.mail_pending)<=now()-$2*interval '1 millisecond'
        -- A reminder of a due date that would be gone by the time its period is up (#4192).
        or exists(select 1 from plan_board.notifications m where m.company_id=n.company_id and m.person_id=n.person_id and m.mail_pending
         and m.kind in ('dueSoon','itemDueSoon') and (m.about->>'due')::timestamptz<=now()+$2*interval '1 millisecond'))
       order by n.person_id,n.id`,[company,period]);
      if(!rows.length) return [];
      const [address]=await db.query('select slug from plan_board.company_address');
      /** @type {Map<string,{company:string,slug:string,person:string,email:string,guest:boolean,notes:Note[]}>} */
      const byPerson=new Map();
      for(const {email,guest,...row} of rows) {
       const one=byPerson.get(row.person)??{company,slug:address?.slug??'',person:row.person,email,guest,notes:[]};
       one.notes.push(noteOf(row));
       byPerson.set(row.person,one);
      }
      return [...byPerson.values()];
     },{fenced:false}));
    } catch(error) { console.error(`Reading the emails due failed for a Company: ${/** @type {Error} */(error).message}`); }
   }
   return due;
  },
  /**
   * Of these notifications of a person, those still to be sent now: unread, of a board they still read, of an event they
   * are still emailed, while the Plan board is still on for the Company (#1798; ../mail-out.mjs reads them again just
   * before each recipient's email). A Company turned off after the batch was read sends none of it and loses nothing: the
   * notifications stay to be sent when it is on again. @param {string} company @param {string} person @param {number[]} ids
   * @returns {Promise<number[]>}
   */
  stillDue:(company,person,ids)=>inCompany({company},async db=>(await db.query(`select n.id from plan_board.notifications n where n.company_id=$1
   and n.person_id=$2 and n.id=any($3::bigint[]) and n.mail_pending and n.read_at is null and public.plan_board_on(n.company_id,null) and ${stillReads} and ${emailsKind} and ${stillToDo}`,[company,person,ids])).map(row=>Number(row.id)),{fenced:false}),
  /** Notifications sent by email, or refused for good by the sending service: no longer to be sent. @param {string} company @param {number[]} ids */
  mailed:(company,ids)=>inCompany({company},async db=>{ await db.query(`update plan_board.notifications set mail_pending=false where ${inOneOrder('n.company_id=$1 and n.id=any($2::bigint[])')}`,[company,ids]); },{fenced:false}),
  /**
   * The person's own email address, to send them their board's address (Email me this address), when they read the
   * board. @param {Asker} by @param {string} boardId
   */
  ownEmail:(by,boardId)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const board=await readBoard(db,by,idOf(boardId));
   const [row]=await db.query('select email from plan_board.people where company_id=$1 and person_id=$2',[by.company,by.person]);
   if(!row?.email) throw new Refused(409,'noOwnEmail');
   return {email:/** @type {string} */(row.email),board:board.name};
  },{snapshot:true}),
});
