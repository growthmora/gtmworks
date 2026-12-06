import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { adminsAlone, boardSettings, guest, uuid } from './contract.mjs';
import { Refused } from './refused.mjs';
import { firstLabels, isColour } from './labels.mjs';
import { isZone, nextDue, reminders, repeats } from './dates.mjs';
import { longestComment, mentionsIn, reactions } from './comments.mjs';
import { isOwnSticker } from './stickers.mjs';
import { imageType, imageTypes, largestFile } from './files.mjs';

// The Plan board's data (#1367, ADR 0045 item 2): a schema of its own in gtmworks's database, `plan_board`, reached by the
// Add-on's own role, which reaches nothing of gtmworks's but the Companies its rows belong to, and whether the Plan board
// is still on for one (public.plan_board_on, asked in each person's transaction but a snapshot read; erase says why). So
// a backup of the install holds the boards and a restore puts them back. Its tables are made by its own migrations
// (./migrations), each applied once, in name order, when the container starts; every table they make is on
// supabase/register.json under the Add-on.
//
// A board holds lists and Plan cards (#1368, spec #1365), and every change people make is written to the board's
// activity in the same transaction as the change itself, with who made it, when, and the values before and after. Every
// read and write runs in a transaction that tells the database the Company the gate said the person is in
// (plan_board.company): the tables' policies let it reach that Company's rows alone, and each query names it too.
//
// Every change reaches everyone on its board as it happens (#1369): once its transaction has committed, so once it is
// written and in the activity, the store hands its activity entry to whoever watches the board (`watch`), in the order
// the board's changes were made. A board's changes are made one at a time (each locks the board first, and is sent in
// the order it locked it), so their entries' ids rise in the order they are sent, and a page that read the board up to
// one entry (`contents`'s `lastChange`) takes every later one from the socket and misses none.
//
// A list's menu (#1380) acts on the whole list: copies it, moves it on its board or to another board of the Company with
// its Plan cards, moves, sorts or archives all its cards, and sets its colour, collapse, pin, card limit and who watches
// it; each act is an activity entry, and an act that changes each card is an entry for each card.
//
// A Plan card's comments (#1376) are Markdown its board's Members and Admins write, mention the board's members in, react
// to with emoji, and edit and delete when they are their own; a card's history is its comments and its other activity,
// newest first. A person watches a card or a whole board (a list, #1380), and a card's reminders reach its watchers too.
const here=dirname(fileURLToPath(import.meta.url));
/**
 * A Company's lock, which a person's transaction takes shared and erase takes alone (#1628): the key of the advisory lock
 * on the Company the query's first value names. public.delete_addon_data takes the same key alone too, written the same
 * way (supabase/migrations/20270617016280_plan_board_on.sql).
 */
const companyLock="hashtextextended('plan_board company '||$1::uuid::text,0)";
const migrationsAt=join(here,'migrations');

/**
 * A board as the Company's boards are listed: with the person's role on it (null when they only read it), so a page offers
 * a board to change only to who may change it (#1642); whether they starred it, and whether it is closed (#1381).
 * @typedef {{id:string,name:string,madeAt:string,visibility:string,role:BoardRole|null,starred:boolean,closed:boolean}} Board
 */

// Where lists and Plan cards stand, as the REA reading records it (data-model.md): a number, the first at 2^47 and each
// added at the end at the end's number plus 16384; one moved or added between two stands at the number between them.
/** The position of the first list of a board, or the first Plan card of a list. */
const origin=2**47;
/** The step after the last one a list or Plan card added at the end is given. */
const step=16384;
/** Two neighbours closer than this are spread again: a double at 2^47 still tells apart numbers 1/32 apart. */
const closest=1;

const notFound=()=>new Refused(404,'notFound');
/** A board's name as kept: its spaces folded too. @param {unknown} value */
const boardNameOf=value=>nameOf(typeof value==='string'?value.replace(/\s+/g,' '):value,200);
/** A name as kept: trimmed, its lines joined (a Plan card's name is one line), and within its length. @param {unknown} value @param {number} longest */
function nameOf(value,longest) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s*[\r\n]+\s*/g,' ').trim();
 if(!name) throw new Refused(400,'nameMissing');
 if([...name].length>longest) throw new Refused(400,'nameTooLong');
 return name;
}
/** A position a move sends: a number above nothing. @param {unknown} value */
function positionOf(value) {
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0) throw new Refused(400,'positionInvalid');
 return value;
}
/** An id from an address, or the missing page. @param {string} id */
const idOf=id=>{ if(!uuid.test(id)) throw notFound(); return id.toLowerCase(); };

/**
 * Who is asking and where: the gate's person, Company and Role there (contract.mjs), and the open page the change came
 * from, if it named one, so that page knows its own changes when they come back on its socket, and the turn-on of the
 * Plan board the gate let the request through under (`onSince`, #1628; none for a visitor). A visitor, who came by a
 * public board's address and is no Member of the Company, has no person and the Role `visitor`.
 * @typedef {{person:string,company:string,role:string,page?:string,onSince?:string|null}} Asker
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
/** An activity entry, as the board's activity reads it. @typedef {{id:number,kind:string,at:string,list:string|null,card:string|null,before:unknown,after:unknown,person:{id:string,name:string|null},board:string}} Entry */
/**
 * A transaction's place in the line of a board's changes, taken when it locks the board: its changes are sent once it
 * has committed and every transaction that locked the board before it is done. @typedef {{changes:Change[],done:boolean}} Turn
 */
/**
 * A connection inside a transaction: its rows for a query, the changes it made, sent once it has committed, its turn
 * on each board it locked, and the boards with a mirror of a card it changed (#1379).
 * @typedef {{query:(text:string,values?:unknown[])=>Promise<any[]>,changes:Change[],turns:Map<string,Turn>,took:(board:string)=>void,mirrors:Set<string>}} Connection
 */

/** An activity entry's columns, as the board's activity and its socket read them. */
const entryColumns=`a.id,a.kind,a.at,a.list_id as list,a.card_id as card,a.before,a.after,
 json_build_object('id',a.person_id,'name',(select p.name from plan_board.people p where p.person_id=a.person_id and p.company_id=a.company_id)) as person`;
/**
 * One change, written to the activity in the transaction that made it, and kept to be sent once that transaction has
 * committed. @returns {Promise<Change>}
 * @param {Connection} db @param {Asker} by
 * @param {{board:string,kind:string,list?:string|null,card?:string|null,before?:object|null,after?:object|null}} entry
 */
async function recordActivity(db,by,{board,kind,list=null,card=null,before=null,after=null}) {
 const [entry]=await db.query(`with a as (insert into plan_board.activity(company_id,board_id,list_id,card_id,person_id,kind,before,after)
  values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb) returning *) select ${entryColumns},a.board_id as board from a`,
 [by.company,board,list,card,by.person,kind,before,after]);
 const change={entry:{...entry,at:new Date(entry.at).toISOString()},page:by.page??null};
 db.changes.push(change);
 // The boards with a mirror of the card (#1379) are told once this commits, so the mirror shows the card as it is now.
 if(card) for(const {board:there} of await db.query('select distinct board_id as board from plan_board.cards where mirror_of=$1',[card])) db.mirrors.add(there);
 return change;
}

/**
 * The boards with a mirror of a card carrying a label (#1379), told once a change of the label commits.
 * @param {Connection} db @param {string} label
 */
async function mirrorsOfLabel(db,label) {
 for(const {board} of await db.query(`select distinct m.board_id as board from plan_board.cards m join plan_board.card_labels x on x.card_id=m.mirror_of
  where x.label_id=$1`,[label])) db.mirrors.add(board);
}

const listColumns='l.id,l.name,l.position,l.archived_at as "archivedAt",l.colour,l.collapsed,l.pinned,l.card_limit as "cardLimit"';
/** An attachment as the page draws it (#1375). */
const attachmentColumns=`a.id,a.name,a.file,a.type,a.size,a.url,a.created_by as "by",a.created_at as "at"`;
/** A sticker placed on a card front as the page draws it (#1375): gtmworks's own by its name, or an upload by its file. */
const stickerColumns=`s.id,s.sticker,(select u.file from plan_board.sticker_uploads u where u.id=s.upload) as file,s.x,s.y,s.rotate`;
/** An instant as the API sends it, written in SQL: ISO 8601 in UTC to the millisecond, as Date#toISOString writes it. @param {string} column */
const isoSql=column=>`to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
// A Plan card as the page draws it: its place, its name, its dates, the people and labels on it (#1372), its
// description (#1373), its checklists in their order, each with its items in theirs, ticked or not, with an item's own
// member and due date (#1374), and its attachments, newest first, its cover and the stickers on its front, in the order
// they were placed (#1375). With its number on the board, whether it is a template, the card it mirrors and who voted on
// it (#1379).
const cardColumns=`c.id,c.list_id as "list",c.name,c.position,c.start_at as "start",c.due_at as "due",c.complete,
 c.repeat,c.reminder,c.description,c.number,c.template,c.mirror_of as "mirrorOf",
 coalesce((select array_agg(v.person_id order by v.voted_at,v.person_id) from plan_board.card_votes v where v.card_id=c.id),'{}') as voters,
 coalesce((select array_agg(m.person_id order by m.added_at,m.person_id) from plan_board.card_members m where m.card_id=c.id),'{}') as members,
 coalesce((select array_agg(x.label_id order by l.created_at,l.id) from plan_board.card_labels x join plan_board.labels l on l.id=x.label_id where x.card_id=c.id),'{}') as labels,
 coalesce((select json_agg(json_build_object('id',k.id,'name',k.name,'position',k.position,'items',
  coalesce((select json_agg(json_build_object('id',i.id,'name',i.name,'position',i.position,'checked',i.checked,'member',i.person_id,'due',${isoSql('i.due_at')})
   order by i.position,i.created_at,i.id) from plan_board.checklist_items i where i.checklist_id=k.id),'[]'::json)) order by k.position,k.created_at,k.id)
  from plan_board.checklists k where k.card_id=c.id),'[]'::json) as checklists,
 coalesce((select json_agg(json_build_object('id',a.id,'name',a.name,'file',a.file,'type',a.type,'size',a.size,'url',a.url,'by',a.created_by,'at',a.created_at)
  order by a.created_at desc,a.id) from plan_board.attachments a where a.card_id=c.id),'[]') as attachments,
 case when c.cover_attachment is null and c.cover_colour is null then null
  else json_build_object('attachment',c.cover_attachment,'colour',c.cover_colour,'size',c.cover_size) end as cover,
 coalesce((select json_agg(json_build_object('id',s.id,'sticker',s.sticker,'file',(select u.file from plan_board.sticker_uploads u where u.id=s.upload),
  'x',s.x,'y',s.y,'rotate',s.rotate) order by s.placed_at,s.id) from plan_board.card_stickers s where s.card_id=c.id),'[]') as stickers`;
const labelColumns='id,name,colour';
/**
 * Whether the person `p` (a row of plan_board.people) reads the board `board` names, in SQL (#1370): any board but a
 * private one, which only its members and the Company's Administrators read; a Guest reads the boards they are on alone
 * (#1371). The people a Plan card's members are picked from (#1372), and those an item's reminder may go to (#1663).
 * @param {string} board
 */
const readsBoardOf=board=>`(p.role='owner' or (p.role<>'guest' and exists(select 1 from plan_board.boards b where b.id=${board} and b.visibility<>'private'))
 or exists(select 1 from plan_board.members m where m.board_id=${board} and m.person_id=p.person_id))`;
/** Whether the person `p` reads the board $2. */
const readsBoard=readsBoardOf('$2');
/** Whether a person of the Company reads a board (readsBoardOf). @param {Connection} db @param {string} company @param {string} board @param {string} person */
const personReads=async(db,company,board,person)=>(await db.query(`select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$3 and ${readsBoard}`,[company,board,person])).length>0;
/** A person as a comment names them: their id and their name as gtmworks has it now (null once they left the Company). @param {string} person */
const personNamed=person=>`json_build_object('id',${person},'name',(select p.name from plan_board.people p where p.person_id=${person} and p.company_id=c.company_id))`;
/**
 * A Plan card's comment as its history reads it (#1376): its author, its Markdown, the people it mentions, when it was
 * written and last edited, and each emoji people reacted with, with who, in the order they were first put on.
 */
const commentColumns=`c.id,c.card_id as card,c.body,c.made_at as "madeAt",c.edited_at as "editedAt",${personNamed('c.person_id')} as person,
 coalesce((select json_agg(${personNamed('u.person')} order by u.n) from unnest(c.mentions) with ordinality u(person,n)),'[]') as mentions,
 coalesce((select json_agg(json_build_object('emoji',r.emoji,'people',r.people) order by r.first,r.emoji) from (select x.emoji,min(x.reacted_at) as first,
  json_agg(${personNamed('x.person_id')} order by x.reacted_at,x.person_id) as people from plan_board.comment_reactions x where x.comment_id=c.id group by x.emoji) r),'[]') as reactions`;
/** A comment row with its dates as the API sends them. @param {any} comment */
const commentOf=comment=>({...comment,madeAt:iso(comment.madeAt),editedAt:iso(comment.editedAt)});
/** The kinds of activity a card's history leaves out: its comments are there themselves, and who watches it is each person's own. */
const notInHistory=Object.freeze(['comment.added','comment.edited','comment.deleted','comment.reacted','comment.unreacted','card.watched','card.unwatched']);
/** A date as the API sends it: ISO 8601 or null. @param {Date|null} at */
const iso=at=>at?at.toISOString():null;
/** An attachment row as the API sends it. @param {any} row */
const attachmentOf=row=>({...row,size:row.size===null?null:Number(row.size),at:new Date(row.at).toISOString()});
/** A card row with its dates as the API sends them. @param {any} card */
const cardOf=card=>({...card,start:iso(card.start),due:iso(card.due),attachments:(card.attachments??[]).map(attachmentOf)});
/**
 * The cards of a board as the person sees them, each mirror card with the card it shows (#1379): that card's name, its
 * labels, its due date and where it is, read live, when the person reads that card's board; and nothing of it but that it
 * is hidden when they do not. @param {Connection} db @param {Asker} by @param {any[]} cards
 */
async function mirrored(db,by,cards) {
 const shown=[...new Set(cards.filter(card=>card.mirrorOf).map(card=>card.mirrorOf))];
 if(!shown.length) return cards;
 const sources=await db.query(`select c.id,c.board_id as board,b.name as "boardName",c.name,c.number,c.due_at as due,c.complete,c.archived_at is not null as archived,
  coalesce((select json_agg(json_build_object('name',l.name,'colour',l.colour) order by l.created_at,l.id) from plan_board.card_labels x join plan_board.labels l on l.id=x.label_id where x.card_id=c.id),'[]') as labels
  from plan_board.cards c join plan_board.boards b on b.id=c.board_id where c.id=any($1::uuid[])`,[shown]);
 /** @type {Map<string,boolean>} */
 const reads=new Map();
 for(const board of new Set(sources.map(source=>source.board))) reads.set(board,(await accessOf(db,by,board)).reads);
 const views=new Map(sources.map(source=>[source.id,reads.get(source.board)?{...source,due:iso(source.due),hidden:false}:{hidden:true}]));
 return cards.map(card=>card.mirrorOf?{...card,mirror:views.get(card.mirrorOf)??{hidden:true}}:card);
}

// A Plan card's attachments, cover and stickers (#1375, spec #1365 stories 45 to 47). A file's bytes are in the install's
// storage under the Company, which gtmworks's gate keeps (contract.mjs, fileHeaders): the store keeps its id, name, type
// and size, and says which files to delete once their rows are gone.
/** The colours a cover may be: a list's (DESIGN.md), as the database checks. */
const coverColours=Object.freeze(['green','amber','red','violet','blue','sky','teal','rose','indigo','slate']);
/** The most stickers one card front holds. */
const largestStickers=30;
/** An attachment's name: trimmed, its lines joined, 1 to 256 characters. @param {unknown} value */
function attachmentName(value) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s+/g,' ').trim();
 if(!name) throw new Refused(400,'nameMissing');
 if([...name].length>256) throw new Refused(400,'nameTooLong');
 return name;
}
/** A link's address: http or https, whole, at most 2048 characters. @param {unknown} value */
function linkOf(value) {
 if(typeof value!=='string') throw new Refused(400,'linkInvalid');
 const typed=value.trim();
 try {
  const url=new URL(typed);
  if((url.protocol!=='http:'&&url.protocol!=='https:')||!url.hostname||url.href.length>2048||/\s/.test(url.href)) throw new Error();
  return url.href;
 } catch { throw new Refused(400,'linkInvalid'); }
}
/** A file the gate stored for the request: its id, size and type (contract.mjs, fileHeaders). @typedef {{id:string,size:number,type:string}} Stored */
/**
 * A file the gate stored for the request, taken off the list of files to delete (public.plan_board_file_drops) in the
 * transaction that makes the row naming it (#1375). The gate listed it before storing it; gtmworks's worker deletes one
 * still listed ten minutes later, and once the worker has taken it, it is gone: the request is refused, and its row is not
 * made. @param {any} db @param {string} company @param {Stored} stored
 */
async function takeFile(db,company,stored) {
 const taken=await db.query('delete from public.plan_board_file_drops where company_id=$1 and file=$2 and upload and taken_at is null returning file',[company,stored.id]);
 if(!taken.length) throw new Refused(409,'fileGone');
}
/**
 * Files whose rows this transaction deletes, listed for gtmworks's worker to delete from storage (#1375): with the rows,
 * or not at all. @param {any} db @param {string} company @param {string[]} files
 */
async function listDropped(db,company,files) {
 if(files.length) await db.query(`insert into public.plan_board_file_drops(company_id,file) select $1,unnest($2::uuid[]) on conflict do nothing`,[company,files]);
}
/** Where a sticker stands on a card front, in hundredths across and down, and how far it is turned. @param {Record<string,unknown>} body @param {{x:number,y:number,rotate:number}} [was] */
function stickerPlace(body,was) {
 const at=(/** @type {string} */ field,/** @type {number} */ least,/** @type {number} */ most)=>{
  const value=body[field]===undefined&&was?was[/** @type {'x'} */(field)]:body[field];
  if(typeof value!=='number'||!Number.isFinite(value)||value<least||value>most) throw new Refused(400,'placeInvalid');
  return value;
 };
 // A sticker placed with no turn stands straight.
 const rotate=body.rotate===undefined&&!was?0:at('rotate',-180,180);
 if(!Number.isInteger(rotate)) throw new Refused(400,'placeInvalid');
 return {x:at('x',0,100),y:at('y',0,100),rotate};
}
/** A date a person set: an ISO 8601 instant with its offset (Z or ±hh:mm, so it names one instant wherever the Add-on runs), or null to take it off. @param {unknown} value @param {string} reason */
function dateOf(value,reason) {
 if(value===null) return null;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Refused(400,reason);
 const at=new Date(value);
 if(Number.isNaN(at.getTime())) throw new Refused(400,reason);
 return at;
}
/**
 * A card's description as a person wrote it (#1373): Markdown kept exactly as written, its line ends as \n, at most 16384
 * characters; one of nothing but spaces is no description, ''. @param {unknown} value
 */
function descriptionOf(value) {
 if(typeof value!=='string') throw new Refused(400,'descriptionInvalid');
 const description=value.replace(/\r\n?/g,'\n');
 if(!description.trim()) return '';
 if([...description].length>16384) throw new Refused(400,'descriptionTooLong');
 return description;
}
/** A file's name as its sender gave it: its folders and control characters dropped, at most 255 characters, or `image`. @param {unknown} value */
function fileName(value) {
 const name=(typeof value==='string'?value:'').replace(/^.*[\\/]/,'').replace(/[\u0000-\u001f\u007f]/g,'').trim();
 return name?[...name].slice(0,255).join(''):'image';
}
/**
 * A copied card's files (#1373): each of its source's copied as its own, and its description naming the copies, so it
 * keeps its images whatever becomes of its source. @param {Connection} db @param {string} from @param {string} to @param {string} person
 */
async function copyFiles(db,from,to,person) {
 const sources=await db.query('select id from plan_board.files where card_id=$1 order by added_at,id',[from]);
 if(!sources.length) return;
 /** @type {Map<string,string>} */
 const copied=new Map();
 for(const {id} of sources) {
  const [copy]=await db.query(`insert into plan_board.files(company_id,board_id,card_id,name,type,size,bytes,added_by,added_at)
   select f.company_id,c.board_id,c.id,f.name,f.type,f.size,f.bytes,$3,f.added_at from plan_board.files f, plan_board.cards c where f.id=$1 and c.id=$2 returning id`,[id,to,person]);
  copied.set(id,copy.id);
 }
 const [{description}]=await db.query('select description from plan_board.cards where id=$1',[to]);
 // Only an image's own address names a file of the card; the same id in a link elsewhere, or in text, is left as written.
 const renamed=description.replace(/\]\(files\/([0-9a-f-]{36})\)/gi,(/** @type {string} */ whole,/** @type {string} */ id)=>copied.has(id.toLowerCase())?`](files/${copied.get(id.toLowerCase())})`:whole);
 if(renamed!==description) await db.query('update plan_board.cards set description=$2 where id=$1',[to,renamed]);
}
/** A label's name: trimmed, its lines joined, at most 100 characters; it may be empty. @param {unknown} value */
function labelName(value) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s+/g,' ').trim();
 if([...name].length>100) throw new Refused(400,'nameTooLong');
 return name;
}
/** A label's colour: one of the thirty (labels.mjs). @param {unknown} value */
function colourOf(value) {
 if(!isColour(value)) throw new Refused(400,'colourInvalid');
 return /** @type {string} */(value);
}
/** The colours a list may be given (#1380): gtmworks's own hues (DESIGN.md), by their names, as the database checks. */
const listColours=Object.freeze(['green','amber','red','violet','blue','sky','teal','rose','indigo','slate']);
/** The most open Plan cards a list's card limit may name. */
const largestLimit=5000;
/** The ways a list's Plan cards are sorted (#1380), each its order in SQL; a tie keeps the order they were in. */
const sorts=Object.freeze({
 newest:'c.created_at desc',
 oldest:'c.created_at',
 name:'c.name collate "und-x-icu"',
 due:'c.due_at nulls last',
});
/** Where positions are counted: a board's lists (archived ones keep their place to come back to), or a list's open Plan cards. */
const ordered=Object.freeze({
 lists:{table:'plan_board.lists',owner:'board_id',open:'true'},
 cards:{table:'plan_board.cards',owner:'list_id',open:'archived_at is null'},
 // A card's checklists, and a checklist's items (#1374).
 checklists:{table:'plan_board.checklists',owner:'card_id',open:'true'},
 items:{table:'plan_board.checklist_items',owner:'checklist_id',open:'true'},
});
/** How long before an item's due date its reminder comes (#1374): a day, as the dates popover offers a card. */
const itemReminder=1440;
/**
 * After a list or a Plan card took a position, the ones beside it are spread out again, in the same order, when two came
 * too close to tell apart (after many dropped into the same gap, or added at the top). It is not a person's change, so it
 * writes no activity; the answer carries where each one stands now, for the page to put them there.
 * @param {Connection} db @param {keyof typeof ordered} kind @param {string} owner the board or the list
 * @returns {Promise<Array<{id:string,position:number}>|null>} each one's new position, or null when none moved
 */
async function spread(db,kind,owner) {
 const {table,owner:column,open}=ordered[kind];
 const order='order by position,created_at,id';
 const positions=(await db.query(`select position from ${table} where ${column}=$1 and ${open} ${order}`,[owner])).map(row=>row.position);
 if(!positions.some((position,index)=>index===0?position<closest:position-positions[index-1]<closest)) return null;
 return db.query(`update ${table} t set position=$2::float8+(s.n-1)*$3::float8
  from (select id,row_number() over (${order}) as n from ${table} where ${column}=$1 and ${open}) s where t.id=s.id
  returning t.id,t.position`,[owner,origin,step]);
}
/**
 * The neighbours spread out after a change (spread), told with that change to everyone on the board.
 * @param {Connection} db @param {Change} change @param {keyof typeof ordered} kind @param {string} owner
 */
async function spreadAfter(db,change,kind,owner) {
 const spreadOut=await spread(db,kind,owner);
 if(spreadOut) change.spreadOut=spreadOut;
 return spreadOut;
}
/** @param {{id:string,name:string,made_at:Date,visibility:string,starred?:boolean,closed_at?:Date|null}} row @param {BoardRole|null} role the person's @returns {Board} */
const boardOf=(row,role)=>({id:row.id,name:row.name,madeAt:row.made_at.toISOString(),visibility:row.visibility,role,starred:Boolean(row.starred),closed:Boolean(row.closed_at)});

// Who may do what on a board (#1370, spec #1365 "Board roles"). A board's members each have a role on it: an Observer
// reads it, a Member also changes its lists and Plan cards, an Admin also changes its settings and its members. A
// Company Administrator acts as Admin on every board of the Company, whether on it or not; a Company Viewer is at most
// an Observer, whatever role they were given. Who is not on a board reads it when it is the Company's (a Member of the
// Company) or public (anyone with its address), and may ask to join it; a private board is the missing page to them.
// A Guest (#1371) reads the boards they are on alone, as a Member or an Observer: every other board, public or the
// Company's, is the missing page to them, and they ask to join none.
/** A board's roles, from the strongest. */
const boardRoles=Object.freeze(/** @type {const} */(['admin','member','observer']));
/** @typedef {typeof boardRoles[number]} BoardRole */
/** A board's visibilities. */
const visibilities=Object.freeze(/** @type {const} */(['private','company','public']));
/**
 * The strongest role a person of a Company Role may be given on a board: a Viewer an Observer, a Guest (#1371) a Member.
 * @param {string} companyRole @param {BoardRole} role @returns {BoardRole}
 */
const cappedRole=(companyRole,role)=>companyRole==='viewer'?'observer':companyRole===guest&&role==='admin'?'member':role;
/** Why a role is refused to a person of a Company Role. @param {string} companyRole */
const roleRefused=companyRole=>new Refused(400,companyRole===guest?'guestNotAdmin':'viewerObserverOnly');
/**
 * The role a person acts in on a board, from the role they were given there and their Role in the Company: a Company
 * Administrator acts as Admin, a Company Viewer as an Observer at most. @param {string|null|undefined} companyRole @param {BoardRole} role @returns {BoardRole}
 */
const actingRole=(companyRole,role)=>companyRole==='owner'?'admin':cappedRole(companyRole??'',role);
/** A board's settings by their names in its API, each its column (migrations/0009_board_menu.sql). */
const settingColumns=Object.freeze({commenting:'commenting',addingMembers:'adding_members',companyEditing:'company_editing',
 showComplete:'show_complete',covers:'covers',cardCounts:'card_counts',cardAging:'card_aging'});
/** @typedef {{commenting:string,addingMembers:string,companyEditing:boolean,showComplete:boolean,covers:boolean,cardCounts:boolean,cardAging:string}} Settings */
const boardColumns=`b.id,b.name,b.visibility,b.description,b.closed_at as "closedAt",b.made_at as "madeAt",b.made_by as "madeBy",${Object.entries(settingColumns).map(([name,column])=>`b.${column} as "${name}"`).join(',')}`;
/** @param {Record<string,any>} row @returns {Settings} */
const settingsOf=row=>/** @type {Settings} */(Object.fromEntries(Object.keys(settingColumns).map(name=>[name,row[name]])));
/**
 * The role the person asking acts in on a board, from the role they were given there (null when they are not on it);
 * null when they are not on it and are no Company Administrator. @param {Asker} by @param {BoardRole|null} member @returns {BoardRole|null}
 */
const roleOn=(by,member)=>member||by.role==='owner'?actingRole(by.role,member??'observer'):null;
/**
 * The role a person acts in on a board, as roleOn gives it, or Member for a Member of the Company not on a board that is
 * not private whose Company editing is on (#1381); never for a Guest (#1371), who acts on the boards they are on alone.
 * @param {Asker} by @param {BoardRole|null|undefined} member
 * @param {{companyEditing:boolean,visibility:string}} board @returns {BoardRole|null}
 */
const roleWith=(by,member,board)=>roleOn(by,member)??(board.companyEditing&&board.visibility!=='private'&&Boolean(by.person)&&by.role!=='visitor'&&by.role!=='viewer'&&by.role!==guest?'member':null);
/**
 * What the person asking may do on a board: their role on it (null when they are not on it and are no Company
 * Administrator), whether they are its member, whether they read it, whether it is closed, and its settings. A Member of
 * the Company who is not on a board that is not private, whose Company editing is on, acts on it as a Member (#1381).
 * @typedef {{id:string,name:string,visibility:string,role:BoardRole|null,member:boolean,reads:boolean,closed:boolean,description:string,madeAt:string,madeBy:string,settings:Settings}} Access
 */
/**
 * The person's access to a board of the Company, or the missing page when it is not the Company's. With `lock`, the
 * board is locked for the change about to be made.
 * @param {Connection} db @param {Asker} by @param {string} id @param {{lock?:boolean}} [options] @returns {Promise<Access>}
 */
async function accessOf(db,by,id,{lock=false}={}) {
 const [found]=await db.query(`select b.id from plan_board.boards b where b.id=$1 and b.company_id=$2${lock?' for update':''}`,[idOf(id),by.company]);
 if(!found) throw notFound();
 if(lock) db.took(found.id);
 // The board and the person's role are read after the board is locked, in statements of their own: one waiting on the
 // lock then reads what a change committed meanwhile gave or took, not what there was when it started to wait.
 const [board]=await db.query(`select ${boardColumns} from plan_board.boards b where b.id=$1`,[found.id]);
 const [{role:member}={role:null}]=by.person?await db.query('select role from plan_board.members where board_id=$1 and person_id=$2',[board.id,by.person]):[];
 const role=roleWith(by,member,board);
 // A Guest (#1371) reads the boards they are on alone.
 const reads=role!==null||(by.role!==guest&&(board.visibility==='public'||(board.visibility==='company'&&Boolean(by.person)&&by.role!=='visitor')));
 return {id:board.id,name:board.name,visibility:board.visibility,role,member:Boolean(member),reads,closed:board.closedAt!==null,
  description:board.description,madeAt:new Date(board.madeAt).toISOString(),madeBy:board.madeBy,settings:settingsOf(board)};
}
/**
 * Whether the person may comment on the board's Plan cards, as its commenting setting says (#1381): nobody; its Members
 * and Admins; its Observers too; every Member of the Company who reads it; or anyone signed in who reads it. Nobody
 * comments on a closed board. The comments of a later ticket of #1365 ask this. @param {Access} access @param {Asker} by
 */
export function mayComment(access,by) {
 if(access.closed||!access.reads) return false;
 const signedIn=Boolean(by.person)&&by.role!=='visitor';
 switch(access.settings.commenting) {
  case 'members': return access.role==='admin'||access.role==='member';
  case 'observers': return access.role!==null;
  case 'company': case 'public': return access.role!==null||signedIn;
  default: return false;
 }
}
/**
 * Whether the person may add and remove the board's members (#1381): its Admins, and its Members too when its setting
 * says so. A Member adds no Admin and removes none. @param {Access} access
 */
export const mayAdd=access=>!access.closed&&(access.role==='admin'||(access.role==='member'&&access.member&&access.settings.addingMembers==='members'));
/**
 * The board when the person reads it, locked when `lock` is set; the missing page otherwise.
 * @param {Connection} db @param {Asker} by @param {string} id @param {{lock?:boolean}} [options]
 */
const readBoard=async(db,by,id,{lock=false}={})=>{
 const access=await accessOf(db,by,id,{lock});
 if(!access.reads) throw notFound();
 return access;
};
/**
 * The board, locked, when the person's role on it is at least `least`: refused with 403 when they read it but may not
 * make the change, the missing page when they do not read it. A closed board takes no change but its reopening and its
 * deletion (`closed`): 409 boardClosed.
 * @param {Connection} db @param {Asker} by @param {string} id @param {'member'|'admin'} least @param {{closed?:boolean}} [options]
 */
const boardFor=async(db,by,id,least,{closed=false}={})=>{
 const access=await readBoard(db,by,id,{lock:true});
 if(access.role!=='admin'&&(least==='admin'||access.role!=='member')) throw new Refused(403,least==='admin'?'adminOnly':'readOnly');
 if(access.closed&&!closed) throw new Refused(409,'boardClosed');
 return access;
};
/**
 * The board, locked unless `lock` is false, when the person may add and remove its members (mayAdd).
 * @param {Connection} db @param {Asker} by @param {string} id @param {{lock?:boolean}} [options]
 */
const adderBoard=async(db,by,id,{lock=true}={})=>{
 const access=await readBoard(db,by,id,{lock});
 // Who may change the board is told it is closed; anyone else that adding members is not theirs (#1370's word).
 if(access.closed&&(access.role==='admin'||access.role==='member')) throw new Refused(409,'boardClosed');
 if(!mayAdd(access)) throw new Refused(403,'adminOnly');
 return access;
};
/** A role a body names. @param {unknown} value @param {readonly string[]} allowed */
const roleOf=(value,allowed=boardRoles)=>{
 if(typeof value!=='string'||!allowed.includes(value)) throw new Refused(400,'roleInvalid');
 return /** @type {BoardRole} */(value);
};
/**
 * A person of the Company, by their id or by their email typed whole, with their Role in the Company ('guest' for a Guest
 * of it, #1371); refused when the Company has nobody so, whom an Admin invites as a Guest instead (inviteGuest).
 * @param {Connection} db @param {Asker} by @param {{person?:unknown,email?:unknown}} body @returns {Promise<{id:string,name:string,companyRole:string}>}
 */
async function personOf(db,by,body) {
 const [found]=typeof body.person==='string'&&uuid.test(body.person)
  ?await db.query('select person_id as id,name,role as "companyRole" from plan_board.people where person_id=$1 and company_id=$2',[body.person.toLowerCase(),by.company])
  :typeof body.email==='string'&&body.email.trim()
   ?await db.query('select person_id as id,name,role as "companyRole" from plan_board.people where email=lower($1) and company_id=$2',[body.email.trim(),by.company])
   :[];
 if(!found) throw new Refused(404,'noSuchPerson');
 return found;
}
/**
 * Whether the board would be left with no member who acts as its Admin if this person stopped being one: a member still
 * in the Company who acts as Admin (actingRole) counts, so a Company Administrator on it whatever they were given, and a
 * Viewer never. @param {Connection} db @param {Asker} by @param {string} board @param {string} person
 */
const lastAdmin=async(db,by,board,person)=>{
 const admins=(await db.query(`select m.person_id from plan_board.members m join plan_board.people p on p.person_id=m.person_id and p.company_id=$2
  where m.board_id=$1 and (p.role='owner' or (m.role='admin' and p.role not in ('viewer','guest')))`,[board,by.company])).map(row=>row.person_id);
 return admins.length===1&&admins[0]===person;
};
/** A new invite link's address: 32 random bytes, as a URL writes them. */
const newToken=()=>randomBytes(32).toString('base64url');
/**
 * Holds a Guest's arrivals and their removal apart for the rest of the transaction: taken before any board's lock by
 * both, so the two never wait on each other in turn. @param {Connection} db @param {string} person
 */
async function guestLock(db,person) { await db.query("select pg_advisory_xact_lock(hashtext('plan_board.guest'),hashtext($1))",[person]); }

/** An email as typed for a Guest's invitation: whole, one @ and a dot after it, at most 120 characters, kept lower case. @param {unknown} value */
function emailOf(value) {
 const email=typeof value==='string'?value.trim().toLowerCase():'';
 if(email.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refused(400,'emailInvalid');
 return email;
}
/** The way gtmworks's invite links are made (lib/company-link.mjs): 256 random bits written in hex, of which only the sha256 is kept. */
const newLinkSecret=()=>randomBytes(32).toString('hex');
const linkHash=(/** @type {string} */ secret)=>createHash('sha256').update(secret).digest('hex');

/** What a change to a Plan card is about, for its activity entry. @param {{board:string,list:string,id:string}} card */
const aboutCard=card=>({board:card.board,list:card.list,card:card.id});
/** Two dates the same instant, or both missing. @param {Date|null} a @param {Date|null} b */
const sameDate=(a,b)=>(a?.getTime()??null)===(b?.getTime()??null);

/**
 * A Plan card's dates as the dates popover saves them (#1372): start, due (with its time), repeat and reminder, all four
 * at once, each one that changed its own activity entry. A repeating rule, a reminder or a done due date needs a due
 * date, and the start is not after the due; a repeating rule keeps the time zone it was set in. A changed due date is
 * no longer done.
 * @param {Connection} db @param {Asker} by @param {any} card the card as read locked @param {unknown} dates
 */
async function changeDates(db,by,card,dates) {
 if(!dates||typeof dates!=='object'||Array.isArray(dates)) throw new Refused(400,'datesInvalid');
 const asked=/** @type {Record<string,unknown>} */(dates);
 for(const field of ['start','due','repeat','reminder']) if(!(field in asked)) throw new Refused(400,'datesInvalid');
 const start=dateOf(asked.start,'startInvalid'), due=dateOf(asked.due,'dueInvalid');
 const repeat=asked.repeat===null?null:repeats.includes(/** @type {string} */(asked.repeat))?/** @type {string} */(asked.repeat):(()=>{ throw new Refused(400,'repeatInvalid'); })();
 const reminder=asked.reminder===null?null:reminders.includes(/** @type {number} */(asked.reminder))?/** @type {number} */(asked.reminder):(()=>{ throw new Refused(400,'reminderInvalid'); })();
 if(!due&&(repeat||reminder!==null)) throw new Refused(400,'dueMissing');
 if(start&&due&&start>due) throw new Refused(400,'startAfterDue');
 // A repeat keeps the zone it was set in while it stays as it is: saving the dates from a browser elsewhere moves no
 // later due date to that browser's clock. A repeat set or changed takes the zone it is set in now.
 const kept=repeat!==null&&repeat===card.repeat&&card.repeat_zone;
 if(repeat&&!kept&&!isZone(asked.zone)) throw new Refused(400,'zoneInvalid');
 const zone=repeat?(kept?card.repeat_zone:/** @type {string} */(asked.zone)):null;
 const about=aboutCard(card);
 /** @type {Array<[string,string,unknown,unknown]>} each change's activity kind, field, value before and after */
 const changed=[];
 if(!sameDate(start,card.start_at)) changed.push(['card.start_changed','start',iso(card.start_at),iso(start)]);
 if(!sameDate(due,card.due_at)) changed.push(['card.due_changed','due',iso(card.due_at),iso(due)]);
 if(repeat!==card.repeat) changed.push(['card.repeat_changed','repeat',card.repeat,repeat]);
 if(reminder!==card.reminder) changed.push(['card.reminder_changed','reminder',card.reminder,reminder]);
 if(!changed.length&&zone===card.repeat_zone) return;
 const complete=sameDate(due,card.due_at)&&card.complete;
 await db.query('update plan_board.cards set start_at=$2,due_at=$3,repeat=$4,repeat_zone=$5,reminder=$6,complete=$7 where id=$1',[card.id,start,due,repeat,zone,reminder,complete]);
 for(const [kind,field,before,after] of changed) {
  await recordActivity(db,by,{...about,kind,before:before===null?null:{[field]:before},after:after===null?null:{[field]:after}});
 }
}

/**
 * Labels of another board put on Plan cards that came to the board `to` (#1372, #1379): each card takes the label of the
 * same name and colour there, made when there is none, in the order the labels were made.
 * @param {Connection} db @param {Asker} by @param {string} to
 * @param {Array<{card:string,name:string,colour:string,created_at:Date}>} labelled
 */
async function labelsThere(db,by,to,labelled) {
 /** @type {Map<string,string>} */
 const there=new Map();
 for(const {card,name,colour} of [...labelled].sort((one,other)=>one.created_at.getTime()-other.created_at.getTime())) {
  const key=`${colour}\n${name}`;
  if(!there.has(key)) {
   const [found]=await db.query('select id from plan_board.labels where board_id=$1 and colour=$2 and name=$3 order by created_at,id limit 1',[to,colour,name]);
   if(found) there.set(key,found.id);
   else {
    const [made]=await db.query('insert into plan_board.labels(company_id,board_id,name,colour,created_by) values ($1,$2,$3,$4,$5) returning id',[by.company,to,name,colour,by.person]);
    await recordActivity(db,by,{board:to,kind:'label.created',after:{label:made.id,name,colour}});
    there.set(key,made.id);
   }
  }
  await db.query('insert into plan_board.card_labels(company_id,board_id,card_id,label_id) values ($1,$2,$3,$4) on conflict do nothing',[by.company,to,card,there.get(key)]);
 }
}
/**
 * Refused when a list or a Plan card would cross between a board an Administrator asked to delete and one that stays
 * (#1367): the erasure takes neither one made after the request nor one from before it carried out of its reach.
 * @param {Connection} db @param {string} from @param {string} to
 */
async function notErasing(db,from,to) {
 const erasing=await db.query(`select b.id from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
  and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=any($1::uuid[])`,[[from,to]]);
 if(erasing.length===1) throw new Refused(409,'erasing');
}
/** The parts of a Plan card a copy keeps, as the Copy form offers them (#1379). */
const copyParts=Object.freeze(['labels','members','dates','checklists']);
/**
 * A card's checklists copied onto another card, in their order, each item as it is: its name, whether it is ticked, its
 * member and its due date (#1374, a list's copy). The other card may be on another board (#1379, a card's copy): there an
 * item keeps its member only when they read that board. @param {Connection} db @param {Asker} by @param {string} from @param {string} to
 */
async function copyChecklists(db,by,from,to) {
 for(const checklist of await db.query('select id from plan_board.checklists where card_id=$1 order by position,created_at,id',[from])) {
  const [made]=await db.query(`insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by)
   select k.company_id,c.board_id,c.id,k.name,k.position,$3 from plan_board.checklists k join plan_board.cards c on c.id=$2
   where k.id=$1 returning id,board_id as board`,[checklist.id,to,by.person]);
  await db.query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,checked,person_id,due_at,created_by)
   select i.company_id,$2,$3,i.name,i.position,i.checked,
    case when exists(select 1 from plan_board.people p where p.company_id=i.company_id and p.person_id=i.person_id and ${readsBoard}) then i.person_id end,
    i.due_at,$4 from plan_board.checklist_items i where i.checklist_id=$1`,[checklist.id,made.board,made.id,by.person]);
 }
}
/** A checklist's or an item's position, from a body or after the last of its kind there. @param {Connection} db @param {'checklists'|'items'} kind @param {string} owner @param {unknown} asked */
async function endOf(db,kind,owner,asked) {
 if(asked!==undefined) return positionOf(asked);
 const {table,owner:column}=ordered[kind];
 const [{last}]=await db.query(`select max(position) as last from ${table} where ${column}=$1`,[owner]);
 return last===null?origin:last+step;
}

/** @param {string} url the Add-on role's connection (PLAN_BOARD_DATABASE_URL) */
export function boardStore(url) {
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
 const inCompany=async({company,onSince=null},work,{snapshot=false,fenced=!snapshot}={})=>{
  const client=await pool.connect();
  /** @type {Change[]} */
  const changes=[];
  /** @type {Map<string,Turn>} */
  const turns=new Map();
  /** @type {Set<string>} */
  const mirrors=new Set();
  let committed=false, committing=false;
  try {
   await client.query(snapshot?'begin isolation level repeatable read read only':'begin');
   await client.query("select set_config('plan_board.company',$1,true)",[company]);
   if(fenced) {
    await client.query(`select pg_advisory_xact_lock_shared(${companyLock})`,[company]);
    // Turned off since the gate let the request through, even if turned on again since: the gate's own answer now, the
    // missing page.
    if(!(await client.query('select public.plan_board_on($1::uuid,$2::timestamptz) as "on"',[company,onSince])).rows[0].on) throw notFound();
   }
   // A board this transaction locked takes its place in the board's line (takeTurn), in the order it was locked.
   const took=(/** @type {string} */ board)=>{ if(!turns.has(board)) turns.set(board,takeTurn(board)); };
   const done=await work({query:async(text,values)=>(await client.query(text,values)).rows,changes,turns,took,mirrors});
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
   // A commit whose answer was lost may have been saved all the same: whoever watches its boards may have missed a
   // change, and is told so (their page reads the board again).
   else if(committing) for(const board of new Set(changes.map(change=>change.entry.board))) for(const watcher of watchers.get(board)??[]) watcher.lost();
   for(const [board,turn] of turns) { turn.done=true; sendInTurn(board); }
   if(committed) for(const board of mirrors) for(const watcher of watchers.get(board)??[]) {
    try { watcher.mirror?.(); } catch(error) { console.error(`A watcher of a board failed: ${/** @type {Error} */(error).message}`); }
   }
  }
 };
 /** The board, locked for a change of its lists or Plan cards, when the person is its Member or Admin. @param {Connection} db @param {Asker} by @param {string} id */
 const lockedBoard=async(db,by,id)=>(await boardFor(db,by,id,'member')).id;
 /**
  * A list of a board of the Company, its board locked for the change.
  * @param {Connection} db @param {Asker} by @param {string} id @param {unknown} [onBoard] the board the page asked from
  */
 const lockedList=async(db,by,id,onBoard)=>{
  const [found]=await db.query('select l.board_id as board from plan_board.lists l where l.id=$1 and l.company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  await lockedBoard(db,by,found.board);
  // Read once the board is locked, so a change that waited for another starts from what that one left.
  const [list]=await db.query(`select ${listColumns},l.board_id as board from plan_board.lists l where l.id=$1`,[idOf(id)]);
  // Moved to another board before the lock was taken: the lock held is not its board's, and the page reads it again.
  if(list.board!==found.board) throw new Refused(409,'changed');
  // Asked from the board the page shows, when it names one: a list moved away from it since is not acted on there unseen.
  if(onBoard!==undefined&&onBoard!==null&&(typeof onBoard!=='string'||onBoard.toLowerCase()!==list.board)) throw new Refused(409,'changed');
  return list;
 };
 /**
  * An open Plan card of a board of the Company (in an open list), its board locked for the change and the card read
  * once it is, so a change that waited for another starts from what that one left. By default the person changes the
  * card (a Member or Admin of its board); `may` 'comment' asks only that they may comment on it (#1376), and 'read' that
  * they read its board (watching it is their own). With `archived`, an archived card of an open list is the one asked
  * for (#1379): `true` that one alone, `'any'` either.
  * @param {Connection} db @param {Asker} by @param {string} id
  * @param {{may?:'change'|'comment'|'read',archived?:boolean|'any',board?:string}} [options] `board`, a board already locked
  * for the change (a card moving to another board locks both, in their order)
  */
 const lockedCard=async(db,by,id,{may='change',archived=false,board}={})=>{
  const [found]=await db.query('select c.board_id as board from plan_board.cards c where c.id=$1 and c.company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  if(may==='change') { if(found.board!==board) await lockedBoard(db,by,found.board); }
  else {
   const access=await accessOf(db,by,found.board,{lock:true});
   if(!access.reads||!by.person) throw notFound();
   if(may==='comment'&&!mayComment(access,by)) throw new Refused(403,'commentRefused');
  }
  const [card]=await db.query(`select c.id,c.board_id as board,c.list_id as list,c.name,c.position,c.start_at,c.due_at,c.complete,c.repeat,c.repeat_zone,c.reminder,c.description,
   c.cover_attachment,c.cover_colour,c.cover_size,c.number,c.template,c.mirror_of,c.archived_at
   from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id=$1 and l.archived_at is null
   ${archived==='any'?'':archived?'and c.archived_at is not null':'and c.archived_at is null'}`,[idOf(id)]);
  if(!card) throw notFound();
  // Its list moved to another board before the lock was taken: the page reads the board again.
  if(card.board!==found.board) throw new Refused(409,'changed');
  return card;
 };
 /** A card as the page draws it. @param {Connection} db @param {string} id */
 const cardRead=async(db,id)=>cardOf((await db.query(`select ${cardColumns} from plan_board.cards c where c.id=$1`,[id]))[0]);
 /**
  * Where a copy or a mirror of a Plan card is made (#1379): the card, of an open list, read by the person; the board it
  * goes on (its own unless the body names another of the Company), locked, of which the person is a Member or Admin; an
  * open list of that board, and a position in it.
  * @param {Connection} db @param {Asker} by @param {string} cardId @param {{board?:unknown,list?:unknown,position?:unknown}} body
  */
 const placeFrom=async(db,by,cardId,body)=>{
  const [source]=await db.query(`select c.id,c.board_id as board,c.mirror_of,c.archived_at from plan_board.cards c join plan_board.lists l on l.id=c.list_id
   where c.id=$1 and c.company_id=$2 and l.archived_at is null`,[idOf(cardId),by.company]);
  if(!source) throw notFound();
  await readBoard(db,by,source.board);
  const board=body.board===undefined||body.board===null?source.board:typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():null;
  if(!board) throw new Refused(400,'boardInvalid');
  try { await lockedBoard(db,by,board); }
  catch(error) { throw board!==source.board&&error instanceof Refused&&error.status===404?new Refused(400,'boardInvalid'):error; }
  // The source is read again and held (a move waits for this copy), and its board is read again if a move came first:
  // nothing is copied from a board the person does not read.
  const [now]=await db.query('select board_id as board,mirror_of,archived_at from plan_board.cards where id=$1 for share',[source.id]);
  if(!now) throw notFound();
  if(now.board!==source.board) await readBoard(db,by,now.board);
  Object.assign(source,now);
  if(board!==source.board) await notErasing(db,source.board,board);
  const list=typeof body.list==='string'&&uuid.test(body.list)?body.list.toLowerCase():null;
  const [open]=list?await db.query('select id from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[list,board]):[];
  if(!open) throw new Refused(400,'listInvalid');
  return {source,board,list:open.id,position:positionOf(body.position)};
 };
 /** A comment as the card's history reads it (#1376). @param {Connection} db @param {string} id */
 const commentRead=async(db,id)=>commentOf((await db.query(`select ${commentColumns} from plan_board.comments c where c.id=$1`,[id]))[0]);
 /**
  * A comment of a Plan card of the Company, with its card locked as `lockedCard` locks it for a comment (the person may
  * comment on it), and refused when it is not the person's own unless `anyone`.
  * @param {Connection} db @param {Asker} by @param {string} id @param {{anyone?:boolean}} [options]
  */
 const lockedComment=async(db,by,id,{anyone=false}={})=>{
  const [found]=await db.query('select card_id as card from plan_board.comments where id=$1 and company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  const card=await lockedCard(db,by,found.card,{may:'comment'});
  const [comment]=await db.query('select id,person_id as person,body,mentions from plan_board.comments where id=$1',[idOf(id)]);
  if(!comment) throw notFound();
  if(!anyone&&comment.person!==by.person) throw new Refused(403,'notYourComment');
  return {comment,card};
 };
 /**
  * A comment's text as it is kept, and the people it mentions: trimmed, 1 to 16384 characters, each person it mentions
  * on the card's board (or, for an edit, mentioned by it already). @param {Connection} db @param {string} board
  * @param {unknown} value @param {string[]} [kept] the people the comment mentioned before
  */
 const commentBody=async(db,board,value,kept=[])=>{
  if(typeof value!=='string'||!value.trim()) throw new Refused(400,'commentMissing');
  const body=value.replace(/\r\n?/g,'\n').trim();
  if([...body].length>longestComment) throw new Refused(400,'commentTooLong');
  const mentions=mentionsIn(body);
  const onBoard=new Set((await db.query('select person_id from plan_board.members where board_id=$1 and person_id=any($2::uuid[])',[board,mentions])).map(row=>row.person_id));
  if(mentions.some(person=>!onBoard.has(person)&&!kept.includes(person))) throw new Refused(400,'mentionInvalid');
  return {body,mentions};
 };
 /** An attachment of an open card of the Company, its board locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
 const lockedAttachment=async(db,by,id)=>{
  const [found]=await db.query('select card_id as card from plan_board.attachments where id=$1 and company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  const card=await lockedCard(db,by,found.card);
  const [attachment]=await db.query('select id,name,file,card_id as card from plan_board.attachments where id=$1',[idOf(id)]);
  if(!attachment||attachment.card!==card.id) throw notFound();
  return {card,attachment};
 };
 /** A sticker placed on an open card of the Company, its board locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
 const lockedSticker=async(db,by,id)=>{
  const [found]=await db.query('select card_id as card from plan_board.card_stickers where id=$1 and company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  const card=await lockedCard(db,by,found.card);
  const [sticker]=await db.query('select id,x,y,rotate,card_id as card from plan_board.card_stickers where id=$1',[idOf(id)]);
  if(!sticker||sticker.card!==card.id) throw notFound();
  return {card,sticker};
 };
 /**
  * A card's cover set as asked (null takes it off), and an activity entry with the cover before and after; the same
  * cover writes nothing. @param {Connection} db @param {Asker} by @param {any} card the card as read locked
  * @param {{attachment:string|null,colour:string|null,size:string}|null} cover
  */
 const coverSet=async(db,by,card,cover)=>{
  const before=card.cover_attachment||card.cover_colour?{attachment:card.cover_attachment,colour:card.cover_colour,size:card.cover_size}:null;
  const after=cover&&(cover.attachment||cover.colour)?cover:null;
  if(JSON.stringify(before)===JSON.stringify(after)) return;
  await db.query('update plan_board.cards set cover_attachment=$2,cover_colour=$3,cover_size=$4 where id=$1',[card.id,after?.attachment??null,after?.colour??null,after?.size??card.cover_size]);
  Object.assign(card,{cover_attachment:after?.attachment??null,cover_colour:after?.colour??null,cover_size:after?.size??card.cover_size});
  await recordActivity(db,by,{...aboutCard(card),kind:'card.cover_changed',before:{cover:before},after:{cover:after}});
 };
 /** A label of a board of the Company, its board locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
 const lockedLabel=async(db,by,id)=>{
  const [found]=await db.query('select board_id as board from plan_board.labels where id=$1 and company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  await lockedBoard(db,by,found.board);
  const [label]=await db.query(`select ${labelColumns},board_id as board from plan_board.labels where id=$1`,[idOf(id)]);
  if(!label) throw notFound();
  return label;
 };
 /**
  * A checklist of an open Plan card (#1374), its board locked for the change and its card read once it is.
  * @param {Connection} db @param {Asker} by @param {string} id
  */
 const lockedChecklist=async(db,by,id)=>{
  const [found]=await db.query('select card_id as card from plan_board.checklists where id=$1 and company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  const card=await lockedCard(db,by,found.card);
  const [checklist]=await db.query('select id,name,position,card_id as card from plan_board.checklists where id=$1',[idOf(id)]);
  if(!checklist) throw notFound();
  return {card,checklist};
 };
 /**
  * An item of a checklist of an open Plan card (#1374), its board locked for the change and its card read once it is.
  * @param {Connection} db @param {Asker} by @param {string} id
  */
 const lockedItem=async(db,by,id)=>{
  const items=`select i.id,i.name,i.position,i.checked,i.person_id as member,i.due_at as due,i.checklist_id as checklist,k.card_id as card
   from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id where i.id=$1`;
  const [found]=await db.query(`${items} and i.company_id=$2`,[idOf(id),by.company]);
  if(!found) throw notFound();
  const card=await lockedCard(db,by,found.card);
  const [item]=await db.query(items,[idOf(id)]);
  // Moved to another card while the lock was waited for: the page reads the board again.
  if(!item) throw notFound();
  if(item.card!==card.id) throw new Refused(409,'changed');
  return {card,item};
 };
 /** A card as the page draws it, with what a write made. @param {Connection} db @param {string} card @param {unknown} made */
 const cardWith=async(db,card,made)=>({...await cardRead(db,card),made});
 return {
  /** Applies every migration the database does not hold yet, one Add-on at a time. */
  async migrate() {
   const client=await pool.connect();
   try {
    await client.query('begin');
    await client.query("select pg_advisory_xact_lock(hashtextextended('plan_board migrations',0))");
    await client.query('create table if not exists plan_board.migrations (name text primary key, applied_at timestamptz not null default now())');
    const {rows}=await client.query('select name from plan_board.migrations');
    const held=new Set(rows.map(row=>row.name));
    for(const name of readdirSync(migrationsAt).filter(file=>file.endsWith('.sql')).sort()) {
     if(held.has(name)) continue;
     await client.query(readFileSync(join(migrationsAt,name),'utf8'));
     await client.query('insert into plan_board.migrations(name) values($1)',[name]);
    }
    await client.query('commit');
   } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
   finally { client.release(); }
  },
  /**
   * The Company's boards the person reads, each with the person's role on it: every one for a Company Administrator; for
   * a Guest those they are on alone (#1371); for anyone else those they are on and those of the Company or public. The open ones, the person's starred boards first
   * (#1381), each group oldest first; or, with `closed`, the closed ones, latest closed first.
   * @param {Asker} by @param {{closed?:boolean}} [options] @returns {Promise<Board[]>}
   */
  boards:(by,{closed=false}={})=>inCompany(by,async db=>(await db.query(`select b.id,b.name,b.made_at,b.visibility,b.closed_at,
   b.company_editing as "companyEditing",m.role as member,
   exists(select 1 from plan_board.board_stars s where s.board_id=b.id and s.person_id=$3::uuid) as starred from plan_board.boards b
   left join plan_board.members m on m.board_id=b.id and m.person_id=$3::uuid
   where b.company_id=$1 and ($2 or (b.visibility<>'private' and not $5) or m.role is not null)
   and (b.closed_at is not null)=$4 order by ${closed?'b.closed_at desc':'starred desc,b.made_at'},b.id`,
  [by.company,by.role==='owner',by.person||null,closed,by.role===guest])).map(row=>boardOf(row,roleWith(by,row.member,row)))),
  /**
   * One board of the Company and the person's access to it, or null when it is not the Company's. A private board the
   * person does not read comes back with `reads` false, no name, and whether they asked to join it, for the page that
   * lets them ask. @param {Asker} by @param {string} id @returns {Promise<Access&{asked?:boolean}|null>}
   */
  async board(by,id) {
   if(!uuid.test(id)) return null;
   try {
    return await inCompany(by,async db=>{
     const access=await accessOf(db,by,id);
     if(access.reads) return access;
     // A Guest is told nothing of a board they are not on: the missing page, not a page that lets them ask (#1371).
     if(by.role===guest) return null;
     // Nothing of a board they do not read but whether they already asked to join it.
     const [asked]=by.person?await db.query('select 1 from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,by.person]):[];
     return {...access,name:'',description:'',asked:Boolean(asked)};
    });
   } catch(error) { if(error instanceof Refused&&error.status===404) return null; throw error; }
  },
  /**
   * A new board of the Company, its maker its first Admin, in the board's activity. It is the Company's unless the
   * maker chose private or public.
   * @param {Asker} by @param {string} name @param {unknown} [visibility] as the request named it @returns {Promise<Board>}
   */
  make:(by,name,visibility='company')=>inCompany(by,async db=>{
   // A Guest makes no board of the Company (#1371); the page offers them none.
   if(by.role===guest) throw new Refused(403,'readOnly');
   if(typeof visibility!=='string'||!visibilities.includes(/** @type {any} */(visibility))) throw new Refused(400,'visibilityInvalid');
   const [row]=await db.query('insert into plan_board.boards(company_id,name,made_by,visibility) values($1,$2,$3,$4) returning id,name,made_at,visibility',[by.company,name,by.person,visibility]);
   await db.query("insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,'admin',$3)",[by.company,row.id,by.person]);
   // A board starts with six unnamed labels, as recorded (#1372), in the picker's order.
   await db.query(`insert into plan_board.labels(company_id,board_id,colour,created_by,created_at)
    select $1,$2,colour,$3,now()+n*interval '1 microsecond' from unnest($4::text[]) with ordinality as first(colour,n)`,[by.company,row.id,by.person,firstLabels]);
   await recordActivity(db,by,{board:row.id,kind:'board.created',after:{name,visibility}});
   // Its maker was just put on it as Admin; a Company Viewer acts on it as the Observer they are at most.
   return boardOf(row,roleOn(by,'admin'));
  }),
  /**
   * The board a Plan card is on, for the card's own address (#1372), as `board` answers it for the person: any open card
   * of an open list of a board of the Company, or null.
   * @param {Asker} by @param {string} card
   */
  async cardBoard(by,card) {
   if(!uuid.test(card)) return null;
   // An archived card of an open list too (#1379): it opens saying it is archived, to be sent back or deleted.
   const [row]=await inCompany(by,db=>db.query(`select c.board_id as board from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.company_id=$2 and l.archived_at is null`,[card.toLowerCase(),by.company]));
   return row?this.board(by,row.board):null;
  },
  /** A person's own choices on the Plan board (#1372): colour-blind mode. @param {Asker} by */
  settings:by=>inCompany(by,async db=>{
   const [row]=await db.query('select colour_blind as "colourBlind" from plan_board.person_settings where company_id=$1 and person_id=$2',[by.company,by.person]);
   return row??{colourBlind:false};
  }),
  /** Colour-blind mode turned on or off, for the person alone. @param {Asker} by @param {{colourBlind?:unknown}} body */
  changeSettings:(by,body)=>inCompany(by,async db=>{
   if(typeof body.colourBlind!=='boolean') throw new Refused(400,'colourBlindInvalid');
   const [row]=await db.query(`insert into plan_board.person_settings(company_id,person_id,colour_blind) values ($1,$2,$3)
    on conflict (company_id,person_id) do update set colour_blind=excluded.colour_blind,set_at=now() returning colour_blind as "colourBlind"`,[by.company,by.person,body.colourBlind]);
   return row;
  }),

  /**
   * A board with its open lists in order, the pinned ones first, each with its open cards in order and whether the asker
   * watches it, and its archived lists, all as of its change `lastChange` (the id of its newest activity entry, 0 for
   * none): every later one comes on the board's socket. With them, what the board menu shows (#1381): its description,
   * who made it and when, whether it is closed, its settings, and the asker's star, watch and what they may do. Each card
   * says when it was last changed (`touched`), for card aging.
   * @param {Asker} by @param {string} id
   */
  contents:(by,id)=>inCompany(by,async db=>{
   const access=await readBoard(db,by,id);
   const {role,member,visibility,id:boardId,name}=access;
   const board={id:boardId,name};
   const lists=await db.query(`select ${listColumns},exists(select 1 from plan_board.list_watchers w where w.list_id=l.id and w.person_id=$2) as watching
    from plan_board.lists l where l.board_id=$1 order by l.pinned desc,l.position,l.created_at,l.id`,[board.id,by.person||null]);
   // Each with when it was last changed, for card aging (#1381); a mirror with the card it shows (#1379).
   const cards=await mirrored(db,by,await db.query(`select ${cardColumns},greatest(c.created_at,(select max(a.at) from plan_board.activity a where a.card_id=c.id)) as touched
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is null and l.archived_at is null order by c.position,c.created_at,c.id`,[board.id]));
   // Its archived cards of open lists, the last archived first (#1379): opened from Archived items, sent back or deleted.
   const archivedCards=(await mirrored(db,by,await db.query(`select ${cardColumns},c.archived_at as "archivedAt" from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.board_id=$1 and c.archived_at is not null and l.archived_at is null order by c.archived_at desc,c.id`,[board.id]))).map(card=>({...cardOf(card),archivedAt:iso(card.archivedAt)}));
   const [{voting}]=await db.query('select voting from plan_board.boards where id=$1',[board.id]);
   const [{last}]=await db.query('select coalesce(max(id),0) as last from plan_board.activity where board_id=$1',[board.id]);
   // The Plan cards the asker watches (#1376), and the board's members, whom a comment mentions.
   const watched=new Set(by.person?(await db.query('select card_id from plan_board.card_watchers where board_id=$1 and person_id=$2',[board.id,by.person])).map(row=>row.card_id):[]);
   const members=(await db.query('select person_id from plan_board.members where board_id=$1 order by added_at,person_id',[board.id])).map(row=>row.person_id);
   const [mine]=await db.query(`select exists(select 1 from plan_board.board_stars where board_id=$1 and person_id=$2::uuid) as starred,
    exists(select 1 from plan_board.board_watchers where board_id=$1 and person_id=$2::uuid) as watching,
    (select p.name from plan_board.people p where p.person_id=$3 and p.company_id=$4) as "madeByName"`,[board.id,by.person||null,access.madeBy,by.company]);
   const open=lists.filter(list=>!list.archivedAt).map(list=>({...list,cards:cards.filter(card=>card.list===list.id).map(card=>({...cardOf(card),touched:new Date(card.touched).toISOString(),watching:watched.has(card.id)}))}));
   // Its labels in the order they were made, and the people a card's members are picked from: those who read the board
   // (#1372). A visitor is shown only the names of the people already on its cards.
   const labels=await db.query(`select ${labelColumns} from plan_board.labels where board_id=$1 order by created_at,id`,[board.id]);
   const people=by.role==='visitor'
    ?await db.query(`select p.person_id as id,p.name from plan_board.people p where p.company_id=$1 and exists(select 1 from plan_board.card_members m
      join plan_board.cards c on c.id=m.card_id where c.board_id=$2 and m.person_id=p.person_id) order by p.name,p.person_id`,[by.company,board.id])
    :await db.query(`select p.person_id as id,p.name from plan_board.people p where p.company_id=$1 and ${readsBoard} order by p.name,p.person_id`,[by.company,board.id]);
   return {...board,visibility,voting,description:access.description,madeAt:access.madeAt,madeBy:{id:access.madeBy,name:mine.madeByName},closed:access.closed,settings:access.settings,
    you:{role,member,starred:mine.starred,watching:mine.watching,mayComment:mayComment(access,by),mayAdd:mayAdd(access)},members:by.role==='visitor'?[]:members,
    lists:open,archivedLists:lists.filter(list=>list.archivedAt),archivedCards,labels,people,lastChange:last};
  },{snapshot:true}),
  /**
   * Watches a board's changes: `watcher` is handed each one once it is committed, in the order they were made, and told
   * when one may have been missed, until the answer is called. @param {string} board @param {Watcher} watcher @returns {()=>void}
   */
  watch(board,watcher) {
   const id=board.toLowerCase();
   const watching=watchers.get(id)??new Set();
   watchers.set(id,watching);
   watching.add(watcher);
   return ()=>{ watching.delete(watcher); if(!watching.size&&watchers.get(id)===watching) watchers.delete(id); };
  },

  /** A new list at the end of a board. @param {Asker} by @param {string} boardId @param {{name?:unknown}} body */
  addList:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   const name=nameOf(body.name,512);
   const [{last}]=await db.query('select max(position) as last from plan_board.lists where board_id=$1',[board]);
   const [list]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,created_by) values ($1,$2,$3,$4,$5) returning ${listColumns}`,[by.company,board,name,last===null?origin:last+step,by.person]);
   await recordActivity(db,by,{board,list:list.id,kind:'list.created',after:{name,position:list.position}});
   return {...list,watching:false,cards:[]};
  }),

  /**
   * One change to a list: its name; its position on its board, or on another board of the Company it moves to with its
   * Plan cards; whether it is archived; its colour; whether it is collapsed or pinned; its card limit; or whether the
   * asker watches it. Each is its own activity entry; a change to what it already is writes nothing.
   * @param {Asker} by @param {string} listId @param {Record<string,unknown>} body
   */
  changeList:(by,listId,body)=>inCompany(by,async db=>{
   const asked=['name','position','archived','colour','collapsed','pinned','cardLimit','watching'].filter(field=>body[field]!==undefined);
   // A move to another board names the board with the position there; anything else is one change at a time. A list
   // that is not there is missing whatever the body says.
   const oneChange=asked.length===1&&(body.board===undefined||asked[0]==='position');
   const [field]=asked;
   let list;
   /** @type {string|null} the board a list moves to, when it is another */
   let to=null;
   if(body.board!==undefined&&body.board!==null) {
    const [found]=await db.query('select l.board_id as board from plan_board.lists l where l.id=$1 and l.company_id=$2',[idOf(listId),by.company]);
    if(!found) throw notFound();
    if(!oneChange) throw new Refused(400,'oneChange');
    const target=typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():null;
    if(!target) throw new Refused(400,'boardInvalid');
    // Both boards locked, always in the same order, so two lists crossing between them wait for each other in turn.
    for(const one of [found.board,target].sort()) {
     // Each locked as lockedBoard locks it (its place in the board's line taken then), and only when the person is a Member
     // or Admin of it (#1370); a board to move to that they do not read is no board they may name.
     try { await lockedBoard(db,by,one); }
     catch(error) { throw one===target&&error instanceof Refused&&error.status===404?new Refused(400,'boardInvalid'):error; }
    }
    [list]=await db.query(`select ${listColumns},l.board_id as board from plan_board.lists l where l.id=$1`,[idOf(listId)]);
    // Moved to a third board while these were being locked: the page reads the board again.
    if(list.board!==found.board&&list.board!==target) throw new Refused(409,'changed');
    if(target!==list.board) to=target;
    // A board an Administrator asked to delete goes with what is on it (#1367): no list crosses between it and a board that
    // stays, so the erasure takes neither one made after the request nor one from before it that was carried out of reach.
    if(to) await notErasing(db,list.board,to);
   } else {
    list=await lockedList(db,by,listId);
    if(!oneChange) throw new Refused(400,'oneChange');
    // An archived list is out of the board: it is renamed, placed or restored, and nothing on its menu reaches it.
    if(list.archivedAt&&!['name','position','archived'].includes(field)) throw notFound();
   }
   const about={board:list.board,list:list.id};
   /** @type {Array<{id:string,position:number}>|null} */
   let spreadOut=null;
   /** @param {string} column @param {unknown} value @param {string} kind @param {string} name the field's name in the activity */
   const set=async(column,value,kind,name=field)=>{
    await db.query(`update plan_board.lists set ${column}=$2 where id=$1`,[list.id,value]);
    await recordActivity(db,by,{...about,kind,before:{[name]:list[field]},after:{[name]:value}});
   };
   if(field==='name') {
    const name=nameOf(body.name,512);
    if(name!==list.name) await set('name',name,'list.renamed');
   } else if(field==='position') {
    const position=positionOf(body.position);
    if(to) {
     if(list.archivedAt) throw notFound();
     // Its Plan cards follow it (their board is the list's, on update cascade), with their members and reminders; its
     // activity stays the history of both. A label is its board's: each card takes the one of the same name and colour on
     // the board it goes to, made there when there is none (#1372).
     const labelled=await db.query(`delete from plan_board.card_labels x using plan_board.cards c, plan_board.labels l
      where c.id=x.card_id and l.id=x.label_id and c.list_id=$1 returning x.card_id as card,l.name,l.colour,l.created_at`,[list.id]);
     await db.query('update plan_board.lists set board_id=$2,position=$3 where id=$1',[list.id,to,position]);
     await labelsThere(db,by,to,labelled);
     const moved={before:{board:list.board,position:list.position},after:{board:to,position}};
     await recordActivity(db,by,{...about,kind:'list.moved',...moved});
     await recordActivity(db,by,{board:to,list:list.id,kind:'list.moved',...moved});
     spreadOut=await spread(db,'lists',to);
    } else if(position!==list.position) {
     await db.query('update plan_board.lists set position=$2 where id=$1',[list.id,position]);
     const change=await recordActivity(db,by,{...about,kind:'list.moved',before:{position:list.position},after:{position}});
     spreadOut=await spreadAfter(db,change,'lists',list.board);
    }
   } else if(field==='archived') {
    if(typeof body.archived!=='boolean') throw new Refused(400,'archivedInvalid');
    if(body.archived!==Boolean(list.archivedAt)) {
     await db.query(`update plan_board.lists set archived_at=${body.archived?'now()':'null'} where id=$1`,[list.id]);
     await recordActivity(db,by,{...about,kind:body.archived?'list.archived':'list.restored',before:{archived:!body.archived},after:{archived:body.archived}});
    }
   } else if(field==='colour') {
    if(body.colour!==null&&!listColours.includes(/** @type {any} */(body.colour))) throw new Refused(400,'colourInvalid');
    if(body.colour!==list.colour) await set('colour',body.colour,'list.colourChanged');
   } else if(field==='collapsed'||field==='pinned') {
    if(typeof body[field]!=='boolean') throw new Refused(400,`${field}Invalid`);
    if(body[field]!==list[field]) await set(field,body[field],`list.${field==='collapsed'?body[field]?'collapsed':'expanded':body[field]?'pinned':'unpinned'}`);
   } else if(field==='cardLimit') {
    const limit=body.cardLimit;
    if(limit!==null&&!(Number.isInteger(limit)&&/** @type {number} */(limit)>=1&&/** @type {number} */(limit)<=largestLimit)) throw new Refused(400,'limitInvalid');
    if(limit!==list.cardLimit) await set('card_limit',limit,'list.limitChanged');
   } else {
    if(typeof body.watching!=='boolean') throw new Refused(400,'watchingInvalid');
    const changed=body.watching
     ?await db.query('insert into plan_board.list_watchers(company_id,list_id,person_id) values ($1,$2,$3) on conflict do nothing returning list_id',[by.company,list.id,by.person])
     :await db.query('delete from plan_board.list_watchers where list_id=$1 and person_id=$2 returning list_id',[list.id,by.person]);
    if(changed.length) await recordActivity(db,by,{...about,kind:body.watching?'list.watched':'list.unwatched',before:{watching:!body.watching},after:{watching:body.watching}});
   }
   const [changed]=await db.query(`select ${listColumns},l.board_id as board,exists(select 1 from plan_board.list_watchers w where w.list_id=l.id and w.person_id=$2) as watching
    from plan_board.lists l where l.id=$1`,[list.id,by.person]);
   return spreadOut?{...changed,spreadOut}:changed;
  }),

  /**
   * A copy of a list, by the name given, right after it on its board, with a copy of each of its open Plan cards in the
   * same order; its colour and card limit come with it. The copy is an activity entry, and so is each card made.
   * @param {Asker} by @param {string} listId @param {{name?:unknown,board?:unknown}} body
   */
  copyList:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   const name=nameOf(body.name,512);
   const [{next}]=await db.query('select min(position) as next from plan_board.lists where board_id=$1 and position>$2',[list.board,list.position]);
   const position=next===null?list.position+step:(list.position+next)/2;
   const [copy]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,colour,card_limit,created_by) values ($1,$2,$3,$4,$5,$6,$7) returning ${listColumns}`,
    [by.company,list.board,name,position,list.colour,list.cardLimit,by.person]);
   await recordActivity(db,by,{board:list.board,list:copy.id,kind:'list.copied',before:{list:list.id,name:list.name},after:{name,position}});
   // Each card copied on its own, so its entry names the very card it was copied from.
   const cards=[];
   for(const source of await db.query('select id from plan_board.cards where list_id=$1 and archived_at is null order by position,created_at,id',[list.id])) {
    // With its dates, its members and its labels (#1372), and its description (#1373), whose images are copied as the new
    // card's own files and named so in it; a template stays one, and a mirror shows the same card (#1379).
    const [made]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,description,template,mirror_of,created_by)
     select company_id,board_id,$2,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,description,template,mirror_of,$3 from plan_board.cards where id=$1 returning id`,[source.id,copy.id,by.person]);
    await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by,added_at)
     select company_id,board_id,$2,person_id,$3,added_at from plan_board.card_members where card_id=$1`,[source.id,made.id,by.person]);
    await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
     select company_id,board_id,$2,label_id from plan_board.card_labels where card_id=$1`,[source.id,made.id]);
    await copyFiles(db,source.id,made.id,by.person);
    // And its checklists, each item ticked or not with its own member and due date (#1374).
    await copyChecklists(db,by,source.id,made.id);
    const card=await cardRead(db,made.id);
    await recordActivity(db,by,{board:list.board,list:copy.id,card:card.id,kind:'card.created',after:{name:card.name,list:copy.id,position:card.position,copiedFrom:source.id}});
    cards.push(card);
   }
   const spreadOut=await spread(db,'lists',list.board);
   const [made]=spreadOut?await db.query(`select ${listColumns} from plan_board.lists l where l.id=$1`,[copy.id]):[copy];
   return {...made,watching:false,cards:await mirrored(db,by,cards),...spreadOut?{spreadOut}:{}};
  }),

  /**
   * Every open Plan card of a list moved to the end of another open list of its board, in the order they were in; each
   * card moved is an activity entry.
   * @param {Asker} by @param {string} listId @param {{list?:unknown,board?:unknown}} body
   */
  moveAllCards:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   if(typeof body.list!=='string'||!uuid.test(body.list)) throw new Refused(400,'listInvalid');
   const [target]=await db.query('select id from plan_board.lists where id=$1 and board_id=$2 and archived_at is null and id<>$3',[body.list.toLowerCase(),list.board,list.id]);
   if(!target) throw new Refused(400,'listInvalid');
   const [{last}]=await db.query('select max(position) as last from plan_board.cards where list_id=$1 and archived_at is null',[target.id]);
   const cards=await db.query('select id,position from plan_board.cards where list_id=$1 and archived_at is null order by position,created_at,id',[list.id]);
   /** @type {Array<{id:string,position:number}>} */
   const moved=[];
   for(const [index,card] of cards.entries()) {
    const position=last===null?origin+index*step:last+(index+1)*step;
    await db.query('update plan_board.cards set list_id=$2,position=$3 where id=$1',[card.id,target.id,position]);
    await recordActivity(db,by,{board:list.board,list:target.id,card:card.id,kind:'card.moved',before:{list:list.id,position:card.position},after:{list:target.id,position}});
    moved.push({id:card.id,position});
   }
   return {list:target.id,cards:moved};
  }),

  /**
   * A list's open Plan cards sorted: by the date they were made, newest or oldest first, by name, or by due date (the
   * cards with none last). The sort is one activity entry, with the order before and after; a sort that changes no
   * card's place writes nothing.
   * @param {Asker} by @param {string} listId @param {{by?:unknown,board?:unknown}} body
   */
  sortCards:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   const order=typeof body.by==='string'&&Object.hasOwn(sorts,body.by)?sorts[/** @type {keyof typeof sorts} */(body.by)]:null;
   if(!order) throw new Refused(400,'sortInvalid');
   const was=(await db.query('select id from plan_board.cards c where list_id=$1 and archived_at is null order by position,created_at,id',[list.id])).map(row=>row.id);
   const now=(await db.query(`select id from plan_board.cards c where list_id=$1 and archived_at is null order by ${order},c.position,c.created_at,c.id`,[list.id])).map(row=>row.id);
   if(now.every((id,index)=>id===was[index])) return {cards:[]};
   const cards=await db.query(`update plan_board.cards t set position=$2::float8+(s.n-1)*$3::float8
    from unnest($4::uuid[]) with ordinality as s(id,n) where t.id=s.id and t.list_id=$1 returning t.id,t.position`,[list.id,origin,step,now]);
   cards.sort((a,b)=>a.position-b.position);
   await recordActivity(db,by,{board:list.board,list:list.id,kind:'list.sorted',before:{order:was},after:{by:body.by,order:now}});
   return {cards};
  }),

  /**
   * A list's open Plan cards archived: all of them, or only the complete ones. Each card archived is an activity entry.
   * @param {Asker} by @param {string} listId @param {{which?:unknown,board?:unknown}} body
   */
  archiveCards:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   if(body.which!=='all'&&body.which!=='complete') throw new Refused(400,'whichInvalid');
   const cards=await db.query(`update plan_board.cards set archived_at=now() where list_id=$1 and archived_at is null${body.which==='complete'?' and complete':''} returning id`,[list.id]);
   for(const card of cards) {
    await recordActivity(db,by,{board:list.board,list:list.id,card:card.id,kind:'card.archived',before:{archived:false},after:{archived:true}});
   }
   return {cards:cards.map(card=>card.id)};
  }),

  /**
   * A new Plan card in an open list: at its end (the default), at its top, or at the position between two of its cards
   * that the composer below a card sends.
   * @param {Asker} by @param {string} listId @param {{name?:unknown,at?:unknown,position?:unknown}} body
   */
  addCard:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId);
   if(list.archivedAt) throw notFound();
   const name=nameOf(body.name,16384);
   if(body.at!==undefined&&body.at!=='top'&&body.at!=='end') throw new Refused(400,'atInvalid');
   if(body.at!==undefined&&body.position!==undefined) throw new Refused(400,'oneChange');
   const [{first,last}]=await db.query('select min(position) as first,max(position) as last from plan_board.cards where list_id=$1 and archived_at is null',[list.id]);
   const position=body.position!==undefined?positionOf(body.position):first===null?origin:body.at==='top'?first/2:last+step;
   const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,created_by) values ($1,$2,$3,$4,$5,$6) returning ${cardColumns}`,[by.company,list.board,list.id,name,position,by.person]);
   const change=await recordActivity(db,by,{board:list.board,list:list.id,card:card.id,kind:'card.created',after:{name,list:list.id,position}});
   const spreadOut=await spreadAfter(db,change,'cards',list.id);
   if(!spreadOut) return card;
   const [made]=await db.query(`select ${cardColumns} from plan_board.cards c where c.id=$1`,[card.id]);
   return {...made,spreadOut};
  }),

  /**
   * One change to a Plan card (#1368, #1372), each its own activity entry, and a change to what it already is writes
   * nothing:
   * - `{list?, position}`: moved to a position in its own list or in another open list of its board;
   * - `{name}`: its title;
   * - `{description}`: its description (#1373), the Markdown as the person wrote it, one entry with before and after;
   * - `{dates:{start, due, repeat, reminder, zone}}`: its dates as the dates popover saves them, all four at once, each
   *   one that changed an entry (null takes one off); a repeating rule needs the time zone it was set in;
   * - `{complete, due}`: its due date marked done or not, naming the due date the person saw. A repeating card marked
   *   done is not left done: its due date (and its start, by as much) moves to the next one, written as `card.repeated`.
   *   A mark sent for a due date the card no longer has (two people marking one occurrence, or a retry after a lost
   *   answer) changes nothing, so no occurrence is skipped.
   * A card in an archived list is out of the board, and is not changed.
   * @param {Asker} by @param {string} cardId @param {{list?:unknown,position?:unknown,name?:unknown,dates?:unknown,complete?:unknown,due?:unknown,description?:unknown}} body
   */
  changeCard:(by,cardId,body)=>inCompany(by,async db=>{
   const asked=['position','name','dates','complete','description','archived','template'].filter(field=>body[/** @type {'name'} */(field)]!==undefined);
   const [field]=asked;
   // A move to another board (#1379) locks both boards, always in the same order, as a list's move does; a board to move
   // to that the person does not read is no board they may name.
   const to=body.board===undefined||body.board===null?null:typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():undefined;
   let card;
   if(to) {
    const [found]=await db.query('select c.board_id as board from plan_board.cards c where c.id=$1 and c.company_id=$2',[idOf(cardId),by.company]);
    if(!found) throw notFound();
    if(to!==found.board) {
     for(const one of [found.board,to].sort()) {
      try { await lockedBoard(db,by,one); }
      catch(error) { throw one===to&&error instanceof Refused&&error.status===404?new Refused(400,'boardInvalid'):error; }
     }
     card=await lockedCard(db,by,cardId,{board:found.board});
    }
   }
   card??=await lockedCard(db,by,cardId,{archived:field==='archived'?'any':false});
   if(asked.length!==1||((body.list!==undefined||body.board!==undefined)&&field!=='position')||(body.due!==undefined&&field!=='complete')) throw new Refused(400,'oneChange');
   if(to===undefined) throw new Refused(400,'boardInvalid');
   // A mirror card shows another card: its name, dates, description and template are that card's, never its own.
   if(card.mirror_of&&['name','dates','complete','description','template'].includes(field)) throw new Refused(400,'mirrorCard');
   const about=aboutCard(card);
   if(body.archived!==undefined) {
    if(typeof body.archived!=='boolean') throw new Refused(400,'archivedInvalid');
    if(body.archived!==Boolean(card.archived_at)) {
     await db.query(`update plan_board.cards set archived_at=${body.archived?'now()':'null'} where id=$1`,[card.id]);
     await recordActivity(db,by,{...about,kind:body.archived?'card.archived':'card.restored',before:{archived:!body.archived},after:{archived:body.archived}});
    }
    return cardRead(db,card.id);
   }
   if(body.template!==undefined) {
    if(typeof body.template!=='boolean') throw new Refused(400,'templateInvalid');
    if(body.template!==card.template) {
     await db.query('update plan_board.cards set template=$2 where id=$1',[card.id,body.template]);
     await recordActivity(db,by,{...about,kind:'card.template',before:{template:card.template},after:{template:body.template}});
    }
    return cardRead(db,card.id);
   }
   if(body.name!==undefined) {
    const name=nameOf(body.name,16384);
    if(name!==card.name) {
     await db.query('update plan_board.cards set name=$2 where id=$1',[card.id,name]);
     await recordActivity(db,by,{...about,kind:'card.renamed',before:{name:card.name},after:{name}});
    }
    return cardRead(db,card.id);
   }
   if(body.dates!==undefined) {
    await changeDates(db,by,card,body.dates);
    return cardRead(db,card.id);
   }
   if(body.description!==undefined) {
    const description=descriptionOf(body.description);
    if(description!==card.description) {
     await db.query('update plan_board.cards set description=$2 where id=$1',[card.id,description]);
     await recordActivity(db,by,{...about,kind:'card.described',before:{description:card.description},after:{description}});
    }
    return cardRead(db,card.id);
   }
   if(body.complete!==undefined) {
    if(typeof body.complete!=='boolean') throw new Refused(400,'completeInvalid');
    if(!card.due_at) throw new Refused(400,'dueMissing');
    const seen=dateOf(body.due??'','dueInvalid');
    if(body.complete===card.complete||seen?.getTime()!==card.due_at.getTime()) return cardRead(db,card.id);
    if(body.complete&&card.repeat) {
     const due=nextDue(card.due_at,card.repeat,card.repeat_zone);
     const start=card.start_at?new Date(card.start_at.getTime()+due.getTime()-card.due_at.getTime()):null;
     await db.query('update plan_board.cards set due_at=$2,start_at=$3 where id=$1',[card.id,due,start]);
     await recordActivity(db,by,{...about,kind:'card.repeated',before:{start:iso(card.start_at),due:iso(card.due_at)},after:{start:iso(start),due:iso(due),repeat:card.repeat}});
    } else {
     await db.query('update plan_board.cards set complete=$2 where id=$1',[card.id,body.complete]);
     await recordActivity(db,by,{...about,kind:'card.completed',before:{complete:card.complete},after:{complete:body.complete}});
    }
    return cardRead(db,card.id);
   }
   const position=positionOf(body.position);
   const board=to??card.board;
   const target=body.list===undefined&&board===card.board?card.list:typeof body.list==='string'&&uuid.test(body.list)?body.list.toLowerCase():(()=>{ throw new Refused(400,'listInvalid'); })();
   const [list]=await db.query('select id from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[target,board]);
   if(!list) throw new Refused(400,'listInvalid');
   /** @type {Array<{id:string,position:number}>|null} */
   let spreadOut=null;
   if(board!==card.board) {
    await notErasing(db,card.board,board);
    // To another board of the Company (#1379): with its dates, reminders, votes and checklists; its members who read that board stay
    // on it, and each of its labels becomes the one of the same name and colour there. Its number is the next of that
    // board's. Both boards' activity tells of the move.
    const labelled=await db.query(`delete from plan_board.card_labels x using plan_board.labels l where l.id=x.label_id and x.card_id=$1
     returning x.card_id as card,l.name,l.colour,l.created_at`,[card.id]);
    await db.query(`delete from plan_board.card_members m where m.card_id=$1 and not exists(select 1 from plan_board.people p
     where p.person_id=m.person_id and p.company_id=$3 and ${readsBoard})`,[card.id,board,by.company]);
    // Its checklists come with it (#1374); an item's member who does not read that board is taken off the item.
    await db.query(`update plan_board.checklist_items i set person_id=null from plan_board.checklists k where k.id=i.checklist_id and k.card_id=$1
     and i.person_id is not null and not exists(select 1 from plan_board.people p where p.person_id=i.person_id and p.company_id=$3 and ${readsBoard})`,[card.id,board,by.company]);
    await db.query('update plan_board.cards set board_id=$2,list_id=$3,position=$4 where id=$1',[card.id,board,target,position]);
    await labelsThere(db,by,board,labelled);
    const moved={before:{board:card.board,list:card.list,position:card.position},after:{board,list:target,position}};
    await recordActivity(db,by,{...about,kind:'card.moved',...moved});
    const change=await recordActivity(db,by,{board,list:target,card:card.id,kind:'card.moved',...moved});
    spreadOut=await spreadAfter(db,change,'cards',target);
   } else if(target!==card.list||position!==card.position) {
    await db.query('update plan_board.cards set list_id=$2,position=$3 where id=$1',[card.id,target,position]);
    const change=await recordActivity(db,by,{board:card.board,list:target,card:card.id,kind:'card.moved',before:{list:card.list,position:card.position},after:{list:target,position}});
    spreadOut=await spreadAfter(db,change,'cards',target);
   }
   const moved=await cardRead(db,card.id);
   return spreadOut?{...moved,spreadOut}:moved;
  }),

  // ---------- the open card's actions (#1379) ----------

  /**
   * A copy of a Plan card, by the name given, at a position of an open list of a board the person may change (its own or
   * another of the Company): with its description and its images (#1373), and the parts chosen of its labels, its members (those who read that board) and its dates.
   * A copy of a template is a card made from it, and is no template. The copy is an activity entry of the board it is
   * made on, naming the card it came from and what it kept.
   * @param {Asker} by @param {string} cardId @param {{name?:unknown,board?:unknown,list?:unknown,position?:unknown,keep?:unknown}} body
   */
  copyCard:(by,cardId,body)=>inCompany(by,async db=>{
   const {source,board,list,position}=await placeFrom(db,by,cardId,body);
   if(source.mirror_of) throw new Refused(400,'mirrorCard');
   // An archived card is sent back to its board before it is copied, as before it is mirrored.
   if(source.archived_at) throw new Refused(400,'cardInvalid');
   const name=nameOf(body.name,16384);
   if(!Array.isArray(body.keep)||body.keep.some(part=>!copyParts.includes(part))) throw new Refused(400,'keepInvalid');
   const keep=copyParts.filter(part=>/** @type {unknown[]} */(body.keep).includes(part));
   // Its description always comes with it, its images copied as the copy's own files (#1373).
   const [made]=await db.query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,description,created_by)
    select $1,$2,$3,$4,$5,${keep.includes('dates')?'start_at,due_at,complete,repeat,repeat_zone,reminder':'null,null,false,null,null,null'},description,$7
    from plan_board.cards where id=$6 returning id`,[by.company,board,list,name,position,source.id,by.person]);
   await copyFiles(db,source.id,made.id,by.person);
   if(keep.includes('members')) {
    await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by,added_at)
     select $1,$2,$3,m.person_id,$4,m.added_at from plan_board.card_members m join plan_board.people p on p.person_id=m.person_id and p.company_id=$1
     where m.card_id=$5 and ${readsBoard}`,[by.company,board,made.id,by.person,source.id]);
   }
   if(keep.includes('labels')) {
    if(board===source.board) await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
     select company_id,board_id,$2,label_id from plan_board.card_labels where card_id=$1`,[source.id,made.id]);
    else await labelsThere(db,by,board,await db.query(`select $2::uuid as card,l.name,l.colour,l.created_at from plan_board.card_labels x
     join plan_board.labels l on l.id=x.label_id where x.card_id=$1`,[source.id,made.id]));
   }
   if(keep.includes('checklists')) await copyChecklists(db,by,source.id,made.id);
   const change=await recordActivity(db,by,{board,list,card:made.id,kind:'card.created',after:{name,list,position,copiedFrom:source.id,kept:keep}});
   const spreadOut=await spreadAfter(db,change,'cards',list);
   const copy=await cardRead(db,made.id);
   return spreadOut?{...copy,spreadOut}:copy;
  }),

  /**
   * A mirror of a Plan card, at a position of an open list of a board the person may change: it shows the card, live, to
   * whoever reads the card's board, and to nobody else. A mirror is not mirrored again: its card is.
   * @param {Asker} by @param {string} cardId @param {{board?:unknown,list?:unknown,position?:unknown}} body
   */
  mirrorCard:(by,cardId,body)=>inCompany(by,async db=>{
   const {source,board,list,position}=await placeFrom(db,by,cardId,body);
   if(source.mirror_of) throw new Refused(400,'mirrorCard');
   if(source.archived_at) throw notFound();
   const [made]=await db.query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,mirror_of,created_by) values ($1,$2,$3,null,$4,$5,$6) returning id`,
    [by.company,board,list,position,source.id,by.person]);
   const change=await recordActivity(db,by,{board,list,card:made.id,kind:'card.created',after:{list,position,mirrorOf:source.id}});
   const spreadOut=await spreadAfter(db,change,'cards',list);
   const [mirror]=await mirrored(db,by,[await cardRead(db,made.id)]);
   return spreadOut?{...mirror,spreadOut}:mirror;
  }),

  /** An archived Plan card deleted for good, as its board's activity says; its mirrors go with it. @param {Asker} by @param {string} cardId */
  deleteCard:(by,cardId)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId,{archived:true});
   // Written before the card goes, while its mirrors still name it, so their boards are told.
   await recordActivity(db,by,{...aboutCard(card),kind:'card.deleted',before:{name:card.name,number:card.number}});
   // Its attachments' files go with it, listed for gtmworks's worker to delete from storage (#1375).
   const files=await db.query('select file from plan_board.attachments where card_id=$1 and file is not null',[card.id]);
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
  vote:(by,cardId,on)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   const [{voting}]=await db.query('select voting from plan_board.boards where id=$1',[card.board]);
   if(!voting) throw new Refused(403,'votingOff');
   const changed=on
    ?await db.query('insert into plan_board.card_votes(company_id,board_id,card_id,person_id) values ($1,$2,$3,$4) on conflict do nothing returning person_id',[by.company,card.board,card.id,by.person])
    :await db.query('delete from plan_board.card_votes where card_id=$1 and person_id=$2 returning person_id',[card.id,by.person]);
   if(changed.length) await recordActivity(db,by,{...aboutCard(card),kind:on?'card.voted':'card.unvoted',...on?{after:{person:by.person}}:{before:{person:by.person}}});
   return cardRead(db,card.id);
  }),

  /**
   * A Plan card as its JSON export holds it (Share, story 53): its fields, its number, its board and list, its labels and
   * members by name, whether it is archived, and its board's activity about it, newest first. For whoever reads its board.
   * @param {Asker} by @param {string} cardId
   */
  card:(by,cardId)=>inCompany(by,async db=>{
   const [found]=await db.query(`select c.board_id as board,c.archived_at from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.company_id=$2 and l.archived_at is null`,[idOf(cardId),by.company]);
   if(!found) throw notFound();
   const board=await readBoard(db,by,found.board);
   const [card]=await mirrored(db,by,[await cardRead(db,idOf(cardId))]);
   const [list]=await db.query('select id,name from plan_board.lists where id=$1',[card.list]);
   const labels=await db.query(`select l.id,l.name,l.colour from plan_board.card_labels x join plan_board.labels l on l.id=x.label_id where x.card_id=$1 order by l.created_at,l.id`,[card.id]);
   const members=await db.query(`select m.person_id as id,coalesce(p.name,'') as name from plan_board.card_members m left join plan_board.people p on p.person_id=m.person_id and p.company_id=$2
    where m.card_id=$1 order by m.added_at,m.person_id`,[card.id,by.company]);
   const activity=await db.query(`select ${entryColumns} from plan_board.activity a where a.card_id=$1 and a.board_id=$2 order by a.id desc`,[card.id,board.id]);
   // Whether the person may change the card (a Member or Admin of its board): only then is it given its email address.
   const changes=board.role==='admin'||board.role==='member';
   return {...card,archived:Boolean(found.archived_at),board:{id:board.id,name:board.name},list,labels,members,activity:activity.map(entry=>({...entry,at:new Date(entry.at).toISOString()})),changes};
  },{snapshot:true}),

  /**
   * A person made a member of a Plan card (#1372): one of the people of the Company the board is in. Already a member,
   * nothing is written.
   * @param {Asker} by @param {string} cardId @param {{person?:unknown}} body
   */
  addCardMember:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   if(typeof body.person!=='string'||!uuid.test(body.person)) throw new Refused(400,'personInvalid');
   const person=body.person.toLowerCase();
   // One who reads the board (#1370): a private board's cards are for its own people.
   if(!await personReads(db,by.company,card.board,person)) throw new Refused(400,'personInvalid');
   const added=await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) values ($1,$2,$3,$4,$5)
    on conflict do nothing returning person_id`,[by.company,card.board,card.id,person,by.person]);
   if(added.length) await recordActivity(db,by,{...aboutCard(card),kind:'card.member_added',after:{person}});
   return cardRead(db,card.id);
  }),
  /** A member taken off a Plan card. Not a member, nothing is written. @param {Asker} by @param {string} cardId @param {string} person */
  removeCardMember:(by,cardId,person)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   const gone=await db.query('delete from plan_board.card_members where card_id=$1 and person_id=$2 returning person_id',[card.id,idOf(person)]);
   if(gone.length) await recordActivity(db,by,{...aboutCard(card),kind:'card.member_removed',before:{person:gone[0].person_id}});
   return cardRead(db,card.id);
  }),

  /** A label of the card's board put on a Plan card. Already on it, nothing is written. @param {Asker} by @param {string} cardId @param {{label?:unknown}} body */
  addCardLabel:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   if(typeof body.label!=='string'||!uuid.test(body.label)) throw new Refused(400,'labelInvalid');
   const [label]=await db.query(`select ${labelColumns} from plan_board.labels where id=$1 and board_id=$2`,[body.label.toLowerCase(),card.board]);
   if(!label) throw new Refused(400,'labelInvalid');
   const added=await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id) values ($1,$2,$3,$4)
    on conflict do nothing returning label_id`,[by.company,card.board,card.id,label.id]);
   if(added.length) await recordActivity(db,by,{...aboutCard(card),kind:'card.label_added',after:{label:label.id,name:label.name,colour:label.colour}});
   return cardRead(db,card.id);
  }),
  /** A label taken off a Plan card. Not on it, nothing is written. @param {Asker} by @param {string} cardId @param {string} labelId */
  removeCardLabel:(by,cardId,labelId)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   const [label]=await db.query(`select ${labelColumns} from plan_board.labels l join plan_board.card_labels x on x.label_id=l.id where x.card_id=$1 and l.id=$2`,[card.id,idOf(labelId)]);
   if(label) {
    await db.query('delete from plan_board.card_labels where card_id=$1 and label_id=$2',[card.id,label.id]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.label_removed',before:{label:label.id,name:label.name,colour:label.colour}});
   }
   return cardRead(db,card.id);
  }),

  // ---------- a Plan card's attachments, cover and stickers (#1375) ----------

  /**
   * A file or a link attached to an open Plan card (story 45): a file the gate stored for the request, by the name it was
   * sent with, or a link by its address and the display text it shows (its address when none is given). With `cover`,
   * the file is an image the card's cover is made of (story 46): it is attached, then made the cover. An activity entry.
   * @param {Asker} by @param {string} cardId @param {{stored?:Stored|null,name?:unknown,url?:unknown,cover?:boolean}} asked
   */
  attach:(by,cardId,{stored=null,name,url,cover=false})=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   let row;
   if(stored) {
    // A board an Administrator asked to delete (#1367) takes no new file: it is about to go.
    const erasing=await db.query(`select 1 from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
     and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=$1`,[card.board]);
    if(erasing.length) throw new Refused(409,'erasing');
    await takeFile(db,by.company,stored);
    const said=attachmentName(name);
    if(cover&&!imageTypes.includes(stored.type)) throw new Refused(400,'notImage');
    [row]=await db.query(`insert into plan_board.attachments as a(company_id,board_id,card_id,name,file,type,size,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
     returning ${attachmentColumns}`,[by.company,card.board,card.id,said,stored.id,stored.type,stored.size,by.person]);
   } else {
    if(cover) throw new Refused(400,'notImage');
    const link=linkOf(url);
    const typed=typeof name==='string'?name.replace(/\s+/g,' ').trim():'';
    const said=typed?attachmentName(typed):[...link].slice(0,256).join('');
    [row]=await db.query(`insert into plan_board.attachments as a(company_id,board_id,card_id,name,url,created_by) values ($1,$2,$3,$4,$5,$6)
     returning ${attachmentColumns}`,[by.company,card.board,card.id,said,link,by.person]);
   }
   const attachment=attachmentOf(row);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_added',after:{attachment}});
   if(cover) await coverSet(db,by,card,{attachment:attachment.id,colour:null,size:card.cover_size});
   return {...await cardRead(db,card.id),attachment:attachment.id};
  }),
  /** An attachment renamed (a link's display text changed). @param {Asker} by @param {string} id @param {{name?:unknown}} body */
  renameAttachment:(by,id,body)=>inCompany(by,async db=>{
   const {card,attachment}=await lockedAttachment(db,by,id);
   const name=attachmentName(body.name);
   if(name!==attachment.name) {
    await db.query('update plan_board.attachments set name=$2 where id=$1',[attachment.id,name]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_renamed',before:{attachment:attachment.id,name:attachment.name},after:{attachment:attachment.id,name}});
   }
   return cardRead(db,card.id);
  }),
  /**
   * An attachment deleted from its card, and the card's cover with it when it was the cover; its file is listed for
   * gtmworks's worker to delete from storage. @param {Asker} by @param {string} id
   */
  deleteAttachment:(by,id)=>inCompany(by,async db=>{
   const {card,attachment}=await lockedAttachment(db,by,id);
   await db.query('delete from plan_board.attachments where id=$1',[attachment.id]);
   await listDropped(db,by.company,attachment.file?[attachment.file]:[]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_deleted',before:{attachment:attachment.id,name:attachment.name}});
   if(card.cover_attachment===attachment.id) await recordActivity(db,by,{...aboutCard(card),kind:'card.cover_changed',
    before:{cover:{attachment:attachment.id,colour:null,size:card.cover_size}},after:{cover:null}});
   return cardRead(db,card.id);
  }),
  /**
   * A card's cover (story 46): one of its image attachments or a colour, and its size, half or full; null takes it off.
   * A size alone changes the size of the cover the card has. An activity entry, with the cover before and after.
   * @param {Asker} by @param {string} cardId @param {{attachment?:unknown,colour?:unknown,size?:unknown}|null} body
   */
  setCover:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(body===null) { await coverSet(db,by,card,null); return cardRead(db,card.id); }
   if(body.size!==undefined&&body.size!=='half'&&body.size!=='full') throw new Refused(400,'sizeInvalid');
   const size=/** @type {string} */(body.size??card.cover_size);
   if(body.attachment!==undefined&&body.colour!==undefined) throw new Refused(400,'oneChange');
   if(body.attachment!==undefined) {
    if(typeof body.attachment!=='string'||!uuid.test(body.attachment)) throw new Refused(400,'attachmentInvalid');
    const [image]=await db.query('select id,type from plan_board.attachments where id=$1 and card_id=$2',[body.attachment.toLowerCase(),card.id]);
    if(!image) throw new Refused(400,'attachmentInvalid');
    if(!imageTypes.includes(image.type)) throw new Refused(400,'notImage');
    await coverSet(db,by,card,{attachment:image.id,colour:null,size});
   } else if(body.colour!==undefined) {
    if(!coverColours.includes(/** @type {any} */(body.colour))) throw new Refused(400,'colourInvalid');
    await coverSet(db,by,card,{attachment:null,colour:/** @type {string} */(body.colour),size});
   } else {
    if(body.size===undefined) throw new Refused(400,'oneChange');
    if(!card.cover_attachment&&!card.cover_colour) throw new Refused(400,'noCover');
    await coverSet(db,by,card,{attachment:card.cover_attachment,colour:card.cover_colour,size});
   }
   return cardRead(db,card.id);
  }),

  /**
   * Who may read a file (#1375): an attachment's file, whoever reads its board; a person's uploaded sticker, that person,
   * and whoever reads a board where it is placed on a card. Its name, type and size; the missing page for anyone else.
   * @param {Asker} by @param {string} file the file's id in storage
   */
  fileOf:(by,file)=>inCompany(by,async db=>{
   const id=idOf(file);
   const [attached]=await db.query('select board_id as board,name,type,size from plan_board.attachments where file=$1 and company_id=$2',[id,by.company]);
   if(attached) { await readBoard(db,by,attached.board); return {name:attached.name,type:attached.type,size:Number(attached.size)}; }
   const [upload]=await db.query('select id,person_id as person,type from plan_board.sticker_uploads where file=$1 and company_id=$2',[id,by.company]);
   if(!upload) throw notFound();
   const named={name:`sticker.${upload.type.slice(6)}`,type:upload.type,size:null};
   if(by.person&&upload.person===by.person) return named;
   for(const {board} of await db.query('select distinct board_id as board from plan_board.card_stickers where upload=$1',[upload.id])) {
    if((await accessOf(db,by,board)).reads) return named;
   }
   throw notFound();
  }),

  /** The stickers the person uploaded, newest first (story 47). @param {Asker} by */
  myStickers:by=>inCompany(by,async db=>db.query(`select id,file,type from plan_board.sticker_uploads where company_id=$1 and person_id=$2
   order by created_at desc,id`,[by.company,by.person])),
  /** A sticker the person uploaded: an image the gate stored for the request. @param {Asker} by @param {Stored|null} stored */
  uploadSticker:(by,stored)=>inCompany(by,async db=>{
   if(!stored) throw new Refused(400,'fileMissing');
   if(!imageTypes.includes(stored.type)) throw new Refused(400,'notImage');
   await takeFile(db,by.company,stored);
   const [row]=await db.query(`insert into plan_board.sticker_uploads(company_id,person_id,file,type) values ($1,$2,$3,$4) returning id,file,type`,
    [by.company,by.person,stored.id,stored.type]);
   return row;
  }),
  /**
   * A sticker the person uploaded deleted, and from every card it was placed on, each an activity entry of its board.
   * Its file is listed for gtmworks's worker to delete from storage. @param {Asker} by @param {string} id @returns {Promise<{id:string}>}
   */
  deleteSticker:(by,id)=>inCompany(by,async db=>{
   const [upload]=await db.query('select id,file from plan_board.sticker_uploads where id=$1 and company_id=$2 and person_id=$3',[idOf(id),by.company,by.person]);
   if(!upload) throw notFound();
   const placed=await db.query('select distinct board_id as board from plan_board.card_stickers where upload=$1 order by 1',[upload.id]);
   // Each board it is on locked, in order, so its removal from each is in that board's line of changes.
   for(const {board} of placed) { await db.query('select id from plan_board.boards where id=$1 for update',[board]); db.took(board); }
   const gone=await db.query(`delete from plan_board.card_stickers s using plan_board.cards c where s.upload=$1 and c.id=s.card_id
    returning s.id,s.board_id as board,s.card_id as card,c.list_id as list`,[upload.id]);
   for(const one of gone) await recordActivity(db,by,{board:one.board,list:one.list,card:one.card,kind:'card.sticker_removed',before:{sticker:one.id}});
   await db.query('delete from plan_board.sticker_uploads where id=$1',[upload.id]);
   await listDropped(db,by.company,[upload.file]);
   return {id:upload.id};
  }),
  /**
   * A sticker placed on an open Plan card's front (story 47): one of gtmworks's own by its name, or one the person
   * uploaded, where its centre stands and how far it is turned. At most 30 on a card. An activity entry.
   * @param {Asker} by @param {string} cardId @param {Record<string,unknown>} body
   */
  placeSticker:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const place=stickerPlace(body);
   let upload=null, sticker=null;
   if(body.upload!==undefined) {
    if(body.sticker!==undefined||typeof body.upload!=='string'||!uuid.test(body.upload)) throw new Refused(400,'stickerInvalid');
    [upload]=await db.query('select id from plan_board.sticker_uploads where id=$1 and company_id=$2 and person_id=$3',[body.upload.toLowerCase(),by.company,by.person]);
    if(!upload) throw new Refused(400,'stickerInvalid');
   } else if(isOwnSticker(body.sticker)) sticker=body.sticker;
   else throw new Refused(400,'stickerInvalid');
   const [{count}]=await db.query('select count(*)::int as count from plan_board.card_stickers where card_id=$1',[card.id]);
   if(count>=largestStickers) throw new Refused(409,'tooManyStickers');
   const [made]=await db.query(`with s as (insert into plan_board.card_stickers(company_id,board_id,card_id,sticker,upload,x,y,rotate,placed_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *) select ${stickerColumns} from s`,[by.company,card.board,card.id,sticker,upload?.id??null,place.x,place.y,place.rotate,by.person]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.sticker_placed',after:{sticker:made}});
   return {...await cardRead(db,card.id),sticker:made.id};
  }),
  /** A placed sticker moved or turned on its card's front. @param {Asker} by @param {string} id @param {Record<string,unknown>} body */
  moveSticker:(by,id,body)=>inCompany(by,async db=>{
   const {card,sticker}=await lockedSticker(db,by,id);
   if(body.x===undefined&&body.y===undefined&&body.rotate===undefined) throw new Refused(400,'placeInvalid');
   const place=stickerPlace(body,sticker);
   if(place.x!==sticker.x||place.y!==sticker.y||place.rotate!==sticker.rotate) {
    await db.query('update plan_board.card_stickers set x=$2,y=$3,rotate=$4 where id=$1',[sticker.id,place.x,place.y,place.rotate]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.sticker_moved',before:{sticker:sticker.id,x:sticker.x,y:sticker.y,rotate:sticker.rotate},
     after:{sticker:sticker.id,...place}});
   }
   return cardRead(db,card.id);
  }),
  /** A placed sticker taken off its card's front. @param {Asker} by @param {string} id */
  removeSticker:(by,id)=>inCompany(by,async db=>{
   const {card,sticker}=await lockedSticker(db,by,id);
   await db.query('delete from plan_board.card_stickers where id=$1',[sticker.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.sticker_removed',before:{sticker:sticker.id}});
   return cardRead(db,card.id);
  }),

  /**
   * An image put on a Plan card from its description's editor (#1373): pasted, dropped or chosen, a PNG, JPEG, GIF or WebP
   * read from its own bytes, up to 10 MiB. It is the card's file, an activity entry, and the description names it by its
   * address, `files/<id>`. @param {Asker} by @param {string} cardId @param {{name?:unknown,bytes:Buffer}} file
   */
  addFile:(by,cardId,{name,bytes})=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(!bytes.length) throw new Refused(400,'fileEmpty');
   if(bytes.length>largestFile) throw new Refused(413,'fileTooLarge');
   const type=imageType(bytes);
   if(!type) throw new Refused(415,'imageOnly');
   const [file]=await db.query(`insert into plan_board.files(company_id,board_id,card_id,name,type,size,bytes,added_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
    returning id,name,type,size`,[by.company,card.board,card.id,fileName(name),type,bytes.length,bytes,by.person]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.file_added',after:{file:file.id,name:file.name,type,size:file.size}});
   return {...file,address:`files/${file.id}`};
  }),
  /**
   * A file of a Plan card, for anyone who reads its board (a visitor a public board's), or null: its name, its type and
   * its bytes. @param {Asker} by @param {string} id
   */
  async file(by,id) {
   if(!uuid.test(id)) return null;
   try {
    return await inCompany(by,async db=>{
     const [found]=await db.query('select board_id as board from plan_board.files where id=$1 and company_id=$2',[id.toLowerCase(),by.company]);
     if(!found) return null;
     await readBoard(db,by,found.board);
     const [file]=await db.query('select name,type,bytes from plan_board.files where id=$1',[id.toLowerCase()]);
     return file??null;
    },{snapshot:true});
   } catch(error) { if(error instanceof Refused&&error.status===404) return null; throw error; }
  },

  /** A new label of a board: one of the thirty colours and a name, which may be empty. @param {Asker} by @param {string} boardId @param {{name?:unknown,colour?:unknown}} body */
  makeLabel:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   const name=labelName(body.name??''), colour=colourOf(body.colour);
   const [label]=await db.query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by) values ($1,$2,$3,$4,$5) returning ${labelColumns}`,[by.company,board,name,colour,by.person]);
   await recordActivity(db,by,{board,kind:'label.created',after:{label:label.id,name,colour}});
   return label;
  }),
  /** A label's name or colour changed, on every card it is on. @param {Asker} by @param {string} labelId @param {{name?:unknown,colour?:unknown}} body */
  changeLabel:(by,labelId,body)=>inCompany(by,async db=>{
   const label=await lockedLabel(db,by,labelId);
   if(body.name===undefined&&body.colour===undefined) throw new Refused(400,'oneChange');
   const name=body.name===undefined?label.name:labelName(body.name), colour=body.colour===undefined?label.colour:colourOf(body.colour);
   if(name!==label.name||colour!==label.colour) {
    await db.query('update plan_board.labels set name=$2,colour=$3 where id=$1',[label.id,name,colour]);
    await mirrorsOfLabel(db,label.id);
    await recordActivity(db,by,{board:label.board,kind:'label.changed',before:{label:label.id,name:label.name,colour:label.colour},after:{label:label.id,name,colour}});
   }
   return {id:label.id,name,colour};
  }),
  /** A label deleted from its board and every card it was on. @param {Asker} by @param {string} labelId */
  deleteLabel:(by,labelId)=>inCompany(by,async db=>{
   const label=await lockedLabel(db,by,labelId);
   await mirrorsOfLabel(db,label.id);
   await db.query('delete from plan_board.labels where id=$1',[label.id]);
   await recordActivity(db,by,{board:label.board,kind:'label.deleted',before:{label:label.id,name:label.name,colour:label.colour}});
   return {id:label.id};
  }),

  // ---------- a Plan card's checklists (#1374, spec #1365 stories 43 and 44) ----------
  // Each write answers with the card as the page draws it, checklists and all, and with what it made, if anything; each
  // change is an activity entry of the card, carrying what the page puts on the board from the board's socket.

  /**
   * A new checklist at the end of an open Plan card, by its name, empty or with a copy of the items of another checklist
   * of the board (their names, none ticked, with no member or due date).
   * @param {Asker} by @param {string} cardId @param {{name?:unknown,copyFrom?:unknown}} body
   */
  addChecklist:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   // A mirror has no checklists of its own: it shows its card's (#1379).
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   const name=nameOf(body.name,512);
   let source=null;
   if(body.copyFrom!==undefined&&body.copyFrom!==null) {
    if(typeof body.copyFrom!=='string'||!uuid.test(body.copyFrom)) throw new Refused(400,'checklistInvalid');
    // A checklist of an open card of the same board.
    [source]=await db.query(`select k.id from plan_board.checklists k join plan_board.cards c on c.id=k.card_id join plan_board.lists l on l.id=c.list_id
     where k.id=$1 and k.board_id=$2 and c.archived_at is null and l.archived_at is null`,[body.copyFrom.toLowerCase(),card.board]);
    if(!source) throw new Refused(400,'checklistInvalid');
   }
   const position=await endOf(db,'checklists',card.id,undefined);
   const [made]=await db.query(`insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by) values ($1,$2,$3,$4,$5,$6) returning id`,
    [by.company,card.board,card.id,name,position,by.person]);
   // Each copy with the item it was copied from, so the page pairs its own drawn copies by that, not by their place (#1663).
   const items=source?await db.query(`with copied as (select gen_random_uuid() as id,i.id as source,i.company_id,i.board_id,i.name,i.position
     from plan_board.checklist_items i where i.checklist_id=$1),
    made as (insert into plan_board.checklist_items(id,company_id,board_id,checklist_id,name,position,created_by)
     select id,company_id,board_id,$2,name,position,$3 from copied returning id)
    select c.id,c.source,c.name,c.position from copied c order by c.position,c.id`,[source.id,made.id,by.person]):[];
   await recordActivity(db,by,{...aboutCard(card),kind:'checklist.added',
    after:{checklist:made.id,name,position,...source?{copiedFrom:source.id}:{},items:items.map(item=>({item:item.id,name:item.name,position:item.position}))}});
   return cardWith(db,card.id,{id:made.id,items:items.map(item=>item.id),copies:Object.fromEntries(items.map(item=>[item.source,item.id]))});
  }),

  /**
   * One change to a checklist: its name, or its position among its card's checklists. A change to what it already is
   * writes nothing. @param {Asker} by @param {string} checklistId @param {{name?:unknown,position?:unknown}} body
   */
  changeChecklist:(by,checklistId,body)=>inCompany(by,async db=>{
   const {card,checklist}=await lockedChecklist(db,by,checklistId);
   if((body.name===undefined)===(body.position===undefined)) throw new Refused(400,'oneChange');
   const about={...aboutCard(card)};
   if(body.name!==undefined) {
    const name=nameOf(body.name,512);
    if(name!==checklist.name) {
     await db.query('update plan_board.checklists set name=$2 where id=$1',[checklist.id,name]);
     await recordActivity(db,by,{...about,kind:'checklist.renamed',before:{checklist:checklist.id,name:checklist.name},after:{checklist:checklist.id,name}});
    }
   } else {
    const position=positionOf(body.position);
    if(position!==checklist.position) {
     await db.query('update plan_board.checklists set position=$2 where id=$1',[checklist.id,position]);
     const change=await recordActivity(db,by,{...about,kind:'checklist.moved',before:{checklist:checklist.id,position:checklist.position},after:{checklist:checklist.id,position}});
     await spreadAfter(db,change,'checklists',card.id);
    }
   }
   return cardRead(db,card.id);
  }),

  /** A checklist deleted with its items. @param {Asker} by @param {string} checklistId */
  deleteChecklist:(by,checklistId)=>inCompany(by,async db=>{
   const {card,checklist}=await lockedChecklist(db,by,checklistId);
   await db.query('delete from plan_board.checklists where id=$1',[checklist.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'checklist.deleted',before:{checklist:checklist.id,name:checklist.name}});
   return cardRead(db,card.id);
  }),

  /**
   * A new item of a checklist, not ticked: at its end, or at the position the page sends.
   * @param {Asker} by @param {string} checklistId @param {{name?:unknown,position?:unknown}} body
   */
  addItem:(by,checklistId,body)=>inCompany(by,async db=>{
   const {card,checklist}=await lockedChecklist(db,by,checklistId);
   const name=nameOf(body.name,16384);
   const position=await endOf(db,'items',checklist.id,body.position);
   const [made]=await db.query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,created_by) values ($1,$2,$3,$4,$5,$6) returning id`,
    [by.company,card.board,checklist.id,name,position,by.person]);
   const change=await recordActivity(db,by,{...aboutCard(card),kind:'item.added',after:{checklist:checklist.id,item:made.id,name,position}});
   await spreadAfter(db,change,'items',checklist.id);
   return cardWith(db,card.id,{id:made.id});
  }),

  /**
   * One change to a checklist item, each its own activity entry, and a change to what it already is writes nothing:
   * - `{name}`: its text;
   * - `{checked}`: ticked or not;
   * - `{checklist?, position}`: moved within its checklist or to another checklist of its card;
   * - `{member}`: its own member, a person who reads the board, or null for none;
   * - `{due}`: its due date, an instant with its offset, or null for none.
   * @param {Asker} by @param {string} itemId @param {Record<string,unknown>} body
   */
  changeItem:(by,itemId,body)=>inCompany(by,async db=>{
   const {card,item}=await lockedItem(db,by,itemId);
   const asked=['name','checked','position','member','due'].filter(field=>body[field]!==undefined);
   if(asked.length!==1||(body.checklist!==undefined&&asked[0]!=='position')) throw new Refused(400,'oneChange');
   const about=aboutCard(card);
   /** @param {string} column @param {unknown} value @param {string} kind @param {string} field @param {unknown} before @param {unknown} after */
   const set=async(column,value,kind,field,before,after=value)=>{
    await db.query(`update plan_board.checklist_items set ${column}=$2 where id=$1`,[item.id,value]);
    return recordActivity(db,by,{...about,kind,before:{item:item.id,[field]:before},after:{item:item.id,[field]:after}});
   };
   const [field]=asked;
   if(field==='name') {
    const name=nameOf(body.name,16384);
    if(name!==item.name) await set('name',name,'item.renamed','name',item.name);
   } else if(field==='checked') {
    if(typeof body.checked!=='boolean') throw new Refused(400,'checkedInvalid');
    if(body.checked!==item.checked) await set('checked',body.checked,body.checked?'item.checked':'item.unchecked','checked',item.checked);
   } else if(field==='position') {
    const position=positionOf(body.position);
    const target=body.checklist===undefined?item.checklist:typeof body.checklist==='string'&&uuid.test(body.checklist)?body.checklist.toLowerCase():null;
    // To another checklist of the same card alone.
    const [there]=target?await db.query('select id from plan_board.checklists where id=$1 and card_id=$2',[target,card.id]):[];
    if(!there) throw new Refused(400,'checklistInvalid');
    if(target!==item.checklist||position!==item.position) {
     await db.query('update plan_board.checklist_items set checklist_id=$2,position=$3 where id=$1',[item.id,target,position]);
     const change=await recordActivity(db,by,{...about,kind:'item.moved',before:{item:item.id,checklist:item.checklist,position:item.position},after:{item:item.id,checklist:target,position}});
     await spreadAfter(db,change,'items',target);
    }
   } else if(field==='member') {
    let member=null;
    if(body.member!==null) {
     if(typeof body.member!=='string'||!uuid.test(body.member)) throw new Refused(400,'personInvalid');
     member=body.member.toLowerCase();
     // One who reads the board (#1370), as a card's members are.
     if(!await personReads(db,by.company,card.board,member)) throw new Refused(400,'personInvalid');
    }
    if(member!==item.member) await set('person_id',member,'item.member_changed','member',item.member);
   } else {
    const due=dateOf(body.due,'dueInvalid');
    if(!sameDate(due,item.due)) await set('due_at',due,'item.due_changed','due',iso(item.due),iso(due));
   }
   return cardRead(db,card.id);
  }),

  /** An item deleted from its checklist. @param {Asker} by @param {string} itemId */
  deleteItem:(by,itemId)=>inCompany(by,async db=>{
   const {card,item}=await lockedItem(db,by,itemId);
   await db.query('delete from plan_board.checklist_items where id=$1',[item.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'item.deleted',before:{item:item.id,checklist:item.checklist,name:item.name}});
   return cardRead(db,card.id);
  }),

  /**
   * An item turned into a Plan card (story 44): a new card named as the item, at the end of the same list, with the
   * item's member as its member and the item's due date as its own; the item goes from its checklist. Two entries: the
   * item turned into the card, on its card, and the card made, which carries its member and due date.
   * @param {Asker} by @param {string} itemId
   */
  convertItem:(by,itemId)=>inCompany(by,async db=>{
   const {card,item}=await lockedItem(db,by,itemId);
   const [{last}]=await db.query('select max(position) as last from plan_board.cards where list_id=$1 and archived_at is null',[card.list]);
   const position=last===null?origin:last+step;
   const [made]=await db.query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,due_at,created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [by.company,card.board,card.list,item.name,position,item.due,by.person]);
   // Its member goes on the card only while they read its board, as addCardMember asks (#1663): one taken off a private
   // board keeps the item, not a way back onto it.
   const members=item.member&&await personReads(db,by.company,card.board,item.member)?[item.member]:[];
   if(members.length) await db.query('insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) values ($1,$2,$3,$4,$5)',[by.company,card.board,made.id,item.member,by.person]);
   await db.query('delete from plan_board.checklist_items where id=$1',[item.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'item.converted',before:{item:item.id,checklist:item.checklist,name:item.name},after:{card:made.id}});
   const change=await recordActivity(db,by,{board:card.board,list:card.list,card:made.id,kind:'card.created',
    after:{name:item.name,list:card.list,position,fromItem:item.id,members,due:iso(item.due)}});
   await spreadAfter(db,change,'cards',card.list);
   return cardWith(db,card.id,await cardRead(db,made.id));
  }),

  /**
   * The reminders that came due (#1372), for each Company with boards, in transactions that name it: a card with
   * a due date not done, whose reminder's time has come, gets one reminder for that due date, for its members who read its board, and then those who watch it (#1376). It reaches
   * them as a notification once notifications come (#1377); until then it is recorded. A due date more than a day gone
   * (a reminder set on an old card, or an Add-on stopped for longer) is not reminded of: a reminder is for what is still
   * to be done soon, and a day late it is noise. A checklist item's reminders are recorded in a transaction of their own
   * (#1663). A transaction that fails is written to the log; the Company's other one and the next Companies are still
   * visited. It is the Add-on's own work, not a person's, so it is not fenced (erase): it records only what the cards
   * already there say, and a card erased takes its reminders with it. @returns {Promise<number>} reminders recorded
   */
  async remind() {
   const companies=(await pool.query('select company_id from plan_board.companies')).rows.map(row=>row.company_id);
   let recorded=0;
   for(const company of companies) {
    // A card's members who read its board (#1663): one taken off a private board, or a board made private, keeps their
    // place on the card but is not reminded of it.
    const cardMembers=`coalesce((select array_agg(m.person_id order by m.added_at,m.person_id) from plan_board.card_members m
     where m.card_id=c.id and exists(select 1 from plan_board.people p where p.company_id=c.company_id and p.person_id=m.person_id and ${readsBoardOf('c.board_id')})),'{}')`;
    try { recorded+=await inCompany({company},async db=>(await db.query(`insert into plan_board.reminders(company_id,board_id,card_id,due_at,reminder,people,watchers)
     select c.company_id,c.board_id,c.id,c.due_at,c.reminder,${cardMembers},
      -- Then those who watch it and are not its members (#1376), kept apart: who watches is each person's own.
      coalesce((select array_agg(w.person_id order by w.watched_at,w.person_id) from plan_board.card_watchers w where w.card_id=c.id
       -- A watcher who no longer reads the board (it went private, or they left it or the Company) is not reminded.
       and exists(select 1 from plan_board.people p where p.company_id=c.company_id and p.person_id=w.person_id and ${readsBoardOf('c.board_id')})
       and not exists(select 1 from plan_board.card_members m where m.card_id=c.id and m.person_id=w.person_id)),'{}')
     from plan_board.cards c join plan_board.lists l on l.id=c.list_id
     where c.company_id=$1 and c.reminder is not null and not c.complete and c.archived_at is null and l.archived_at is null
      and c.due_at<=now()+c.reminder*interval '1 minute' and c.due_at>now()-interval '1 day'
     on conflict (card_id,due_at) do nothing returning id`,[company])).length,{fenced:false}); }
    catch(error) { console.error(`Recording reminders failed for a Company: ${/** @type {Error} */(error).message}`); }
    // A checklist item's due date (#1374), not ticked, a day before, in its own transaction (#1663): one that fails does
    // not take the cards' reminders with it. It goes to the item's member while they read the board, and otherwise to
    // the card's members, as an item with no member's does.
    const itemMember=`exists(select 1 from plan_board.people p where p.company_id=i.company_id and p.person_id=i.person_id and ${readsBoardOf('i.board_id')})`;
    try { recorded+=await inCompany({company},async db=>(await db.query(`insert into plan_board.item_reminders(company_id,board_id,card_id,item_id,due_at,reminder,people)
     select i.company_id,i.board_id,c.id,i.id,i.due_at,$2::int,case when ${itemMember} then array[i.person_id] else ${cardMembers} end
     from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id join plan_board.cards c on c.id=k.card_id join plan_board.lists l on l.id=c.list_id
     where i.company_id=$1 and i.due_at is not null and not i.checked and not c.complete and c.archived_at is null and l.archived_at is null
      and i.due_at<=now()+$2::int*interval '1 minute' and i.due_at>now()-interval '1 day'
     on conflict (item_id,due_at) do nothing returning id`,[company,itemReminder])).length,{fenced:false}); }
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

  // ---------- a Plan card's comments, its history, and watching (#1376) ----------

  /**
   * A Plan card's history (spec #1365 story 51), for whoever reads its board: its comments, newest first, each with its
   * author, its mentions and its reactions; and its other activity on this board (what it did on a board it was moved
   * from stays that board's, which its reader may not read), newest first, the last 200 entries, which the page
   * interleaves with the comments when Show details is on. Who watches the card is no one's history but their own.
   * @param {Asker} by @param {string} cardId
   */
  history:(by,cardId)=>inCompany(by,async db=>{
   const [card]=await db.query('select id,board_id as board from plan_board.cards where id=$1 and company_id=$2',[idOf(cardId),by.company]);
   if(!card) throw notFound();
   await readBoard(db,by,card.board);
   const comments=(await db.query(`select ${commentColumns} from plan_board.comments c where c.card_id=$1 order by c.made_at desc,c.id desc`,[card.id])).map(commentOf);
   const activity=await db.query(`select ${entryColumns} from plan_board.activity a where a.card_id=$1 and a.board_id=$2 and a.kind<>all($3::text[])
    order by a.id desc limit 200`,[card.id,card.board,notInHistory]);
   return {card:card.id,comments,activity:activity.map(entry=>({...entry,at:new Date(entry.at).toISOString()}))};
  },{snapshot:true}),
  /**
   * A comment written on a Plan card by one who may comment on it (#1376): Markdown, mentioning people of the board.
   * @param {Asker} by @param {string} cardId @param {{body?:unknown}} body
   */
  addComment:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId,{may:'comment'});
   const said=await commentBody(db,card.board,body.body);
   const [made]=await db.query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,body,mentions) values ($1,$2,$3,$4,$5,$6) returning id`,
    [by.company,card.board,card.id,by.person,said.body,said.mentions]);
   await recordActivity(db,by,{...aboutCard(card),kind:'comment.added',after:{comment:made.id}});
   return commentRead(db,made.id);
  }),
  /**
   * A comment's text changed by its author, marked edited; the people it already mentioned may stay mentioned though no
   * longer on the board. The same text writes nothing. @param {Asker} by @param {string} commentId @param {{body?:unknown}} body
   */
  editComment:(by,commentId,body)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId);
   const said=await commentBody(db,card.board,body.body,comment.mentions);
   if(said.body!==comment.body) {
    await db.query('update plan_board.comments set body=$2,mentions=$3,edited_at=now() where id=$1',[comment.id,said.body,said.mentions]);
    await recordActivity(db,by,{...aboutCard(card),kind:'comment.edited',after:{comment:comment.id}});
   }
   return commentRead(db,comment.id);
  }),
  /** A comment deleted by its author, with its reactions: nothing of its text is kept. @param {Asker} by @param {string} commentId */
  deleteComment:(by,commentId)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId);
   await db.query('delete from plan_board.comments where id=$1',[comment.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'comment.deleted',before:{comment:comment.id}});
   return {id:comment.id};
  }),
  /**
   * An emoji of the set put on a comment, or taken off it, by one who may comment on its card; each person puts each
   * emoji once. Putting on what is on, or taking off what is not, writes nothing.
   * @param {Asker} by @param {string} commentId @param {{emoji?:unknown,on?:unknown}} body
   */
  react:(by,commentId,body)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId,{anyone:true});
   if(typeof body.emoji!=='string'||!reactions.includes(body.emoji)) throw new Refused(400,'emojiInvalid');
   if(typeof body.on!=='boolean') throw new Refused(400,'onInvalid');
   const changed=body.on
    ?await db.query(`insert into plan_board.comment_reactions(company_id,board_id,comment_id,person_id,emoji) values ($1,$2,$3,$4,$5)
      on conflict do nothing returning emoji`,[by.company,card.board,comment.id,by.person,body.emoji])
    :await db.query('delete from plan_board.comment_reactions where comment_id=$1 and person_id=$2 and emoji=$3 returning emoji',[comment.id,by.person,body.emoji]);
   if(changed.length) await recordActivity(db,by,{...aboutCard(card),kind:body.on?'comment.reacted':'comment.unreacted',after:{comment:comment.id,emoji:body.emoji}});
   return commentRead(db,comment.id);
  }),
  /**
   * The person watches a Plan card, or stops (#1376): anyone signed in who reads its board, for themselves alone. The
   * same as it is writes nothing. @param {Asker} by @param {string} cardId @param {{watching?:unknown}} body
   */
  watchCard:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId,{may:'read'});
   if(typeof body.watching!=='boolean') throw new Refused(400,'watchingInvalid');
   const changed=body.watching
    ?await db.query('insert into plan_board.card_watchers(company_id,board_id,card_id,person_id) values ($1,$2,$3,$4) on conflict do nothing returning card_id',[by.company,card.board,card.id,by.person])
    :await db.query('delete from plan_board.card_watchers where card_id=$1 and person_id=$2 returning card_id',[card.id,by.person]);
   if(changed.length) await recordActivity(db,by,{...aboutCard(card),kind:body.watching?'card.watched':'card.unwatched',before:{watching:!body.watching},after:{watching:body.watching}});
   return {id:card.id,watching:body.watching};
  }),

  /**
   * A board's activity, newest first: each change with its author (their name as gtmworks has it now), its time, what it
   * was about and the values before and after; for its Activity panel (#1381), the names its list and Plan card have now
   * and the name of the person it was about. With `only` comments, its comments alone (the Comments tab).
   * @param {Asker} by @param {string} boardId @param {{before?:number,limit?:number,only?:'comments'}} [page]
   */
  activity:(by,boardId,{before,limit=50,only}={})=>inCompany(by,async db=>{
   const board=await readBoard(db,by,boardId);
   // Its invite links and requests to join are left out for anyone but its Admins, as its socket leaves them out.
   // A list or card is named as it is now only while it is on this board: one moved to another board, which the reader
   // may not read, is named here by what its entries recorded.
   return db.query(`select ${entryColumns},(select l.name from plan_board.lists l where l.id=a.list_id and l.board_id=a.board_id) as "listName",
    (select c.name from plan_board.cards c where c.id=a.card_id and c.board_id=a.board_id) as "cardName",
    (select p.name from plan_board.people p where p.company_id=a.company_id and p.person_id::text=coalesce(a.after->>'person',a.before->>'person')) as "subjectName"
    from plan_board.activity a where a.board_id=$1 and ($2::bigint is null or a.id<$2) and a.kind<>all($4::text[]) and ($5::boolean is false or a.kind like 'comment.%')
    order by a.id desc limit $3`,
   [board.id,before??null,Math.min(Math.max(limit,1),200),board.role==='admin'?[]:adminsAlone,only==='comments']);
  }),

  // ---------- who is on a board, and who may see it (#1370) ----------

  /**
   * The board's people as anyone who reads it sees them: its members with their role (an Administrator's or a Viewer's
   * as it acts), its visibility and the asker's own standing. Its Admins see too its invite link and the requests to join.
   * @param {Asker} by @param {string} boardId
   */
  members:(by,boardId)=>inCompany(by,async db=>{
   const access=await readBoard(db,by,boardId);
   const members=(await db.query(`select m.person_id as id,coalesce(p.name,'') as name,m.role,p.role as "companyRole" from plan_board.members m
    left join plan_board.people p on p.person_id=m.person_id and p.company_id=$2 where m.board_id=$1 order by m.added_at,m.person_id`,[access.id,by.company]))
    .map(row=>({...row,role:actingRole(row.companyRole,row.role)}));
   const [asked]=by.person?await db.query('select 1 from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,by.person]):[];
   const answer={visibility:access.visibility,members,you:{id:by.person||null,role:access.role,member:access.member,asked:Boolean(asked),mayAdd:mayAdd(access)}};
   if(access.role!=='admin') return answer;
   const [link]=await db.query('select token,role from plan_board.invite_links where board_id=$1',[access.id]);
   const requests=await db.query(`select r.person_id as id,coalesce(p.name,'') as name,p.role as "companyRole",r.asked_at as "askedAt" from plan_board.join_requests r
    left join plan_board.people p on p.person_id=r.person_id and p.company_id=$2 where r.board_id=$1 order by r.asked_at,r.person_id`,[access.id,by.company]);
   return {...answer,link:link??null,requests};
  }),

  /**
   * People of the Company a board Admin may invite: not on the board yet, whose name holds what was typed, or whose
   * email is what was typed, whole. Each comes with their Role in the Company, so a Viewer is offered Observer alone.
   * Nobody's email is answered back. @param {Asker} by @param {string} boardId @param {string} typed
   */
  invitable:(by,boardId,typed)=>inCompany(by,async db=>{
   const access=await adderBoard(db,by,boardId);
   const said=typed.replace(/\s+/g,' ').trim();
   if(!said) return [];
   return db.query(`select p.person_id as id,p.name,p.role as "companyRole" from plan_board.people p where p.company_id=$2
    and not exists(select 1 from plan_board.members m where m.board_id=$1 and m.person_id=p.person_id)
    and (strpos(lower(p.name),lower($3))>0 or p.email=lower($3)) order by p.name,p.person_id limit 10`,[access.id,by.company,said]);
  }),

  /**
   * A person of the Company put on the board by an Admin, by their id or email, with a role: a Viewer of the Company as
   * an Observer only. One who asked to join is answered so.
   * @param {Asker} by @param {string} boardId @param {{person?:unknown,email?:unknown,role?:unknown}} body
   */
  addMember:(by,boardId,body)=>inCompany(by,async db=>{
   await adderBoard(db,by,boardId,{lock:false});
   const role=roleOf(body.role);
   let person=await personOf(db,by,body);
   // A Guest is added holding their lock before the board's, the order their removal takes, and read again under it: a
   // removal under way ends first and they are no one to add, or it waits and finds this board among theirs.
   if(person.companyRole===guest) { await guestLock(db,person.id); person=await personOf(db,by,body); }
   const access=await adderBoard(db,by,boardId);
   // A Member who may add members (#1381) adds no Admin.
   if(role==='admin'&&access.role!=='admin') throw new Refused(403,'adminOnly');
   if(cappedRole(person.companyRole,role)!==role) throw roleRefused(person.companyRole);
   const [made]=await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$5)
    on conflict (board_id,person_id) do nothing returning person_id`,[by.company,access.id,person.id,role,by.person]);
   if(!made) throw new Refused(409,'alreadyMember');
   await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,person.id]);
   await recordActivity(db,by,{board:access.id,kind:'member.added',after:{person:person.id,role}});
   return {id:person.id,name:person.name,role,companyRole:person.companyRole};
  }),

  /**
   * A member's role changed by an Admin; a Company Viewer is an Observer only, and the board keeps one Admin at least.
   * @param {Asker} by @param {string} boardId @param {string} personId @param {{role?:unknown}} body
   */
  changeMember:(by,boardId,personId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const role=roleOf(body.role);
   const [member]=await db.query(`select m.person_id as id,m.role,p.role as "companyRole" from plan_board.members m
    left join plan_board.people p on p.person_id=m.person_id and p.company_id=$3 where m.board_id=$1 and m.person_id=$2`,[access.id,idOf(personId),by.company]);
   if(!member) throw notFound();
   if(cappedRole(member.companyRole,role)!==role) throw roleRefused(member.companyRole);
   if(member.role===role) return {id:member.id,role};
   if(member.role==='admin'&&await lastAdmin(db,by,access.id,member.id)) throw new Refused(409,'lastAdmin');
   await db.query('update plan_board.members set role=$3 where board_id=$1 and person_id=$2',[access.id,member.id,role]);
   await recordActivity(db,by,{board:access.id,kind:'member.role',before:{person:member.id,role:member.role},after:{person:member.id,role}});
   return {id:member.id,role};
  }),

  /**
   * A member taken off the board: by an Admin, or by themselves, leaving it. The board keeps one Admin at least.
   * @param {Asker} by @param {string} boardId @param {string} personId
   */
  removeMember:(by,boardId,personId)=>inCompany(by,async db=>{
   const leaving=Boolean(by.person)&&idOf(personId)===by.person;
   const access=leaving?await accessOf(db,by,boardId,{lock:true}):await adderBoard(db,by,boardId);
   if(leaving&&!access.member) throw notFound();
   // Nobody leaves a closed board either: it is kept as it was closed until it is reopened.
   if(leaving&&access.closed) throw new Refused(409,'boardClosed');
   const [member]=await db.query(`select m.person_id as id,m.role,p.role as "companyRole" from plan_board.members m
    left join plan_board.people p on p.person_id=m.person_id and p.company_id=$3 where m.board_id=$1 and m.person_id=$2`,[access.id,idOf(personId),by.company]);
   if(!member) throw notFound();
   // A Member who may remove members (#1381) removes no one who acts as Admin.
   if(!leaving&&access.role!=='admin'&&actingRole(member.companyRole,member.role)==='admin') throw new Refused(403,'adminOnly');
   if(member.role==='admin'&&await lastAdmin(db,by,access.id,member.id)) throw new Refused(409,'lastAdmin');
   await db.query('delete from plan_board.members where board_id=$1 and person_id=$2',[access.id,member.id]);
   await recordActivity(db,by,leaving?{board:access.id,kind:'member.left',before:{person:member.id,role:member.role}}
    :{board:access.id,kind:'member.removed',before:{person:member.id,role:member.role}});
   return {id:member.id};
  }),

  /**
   * One change to a board (#1381): its name or description, by its Members and Admins; its visibility (#1370), whether it
   * is closed, or one of its settings, by its Admins alone. Each is an activity entry with its before and after; a change
   * to what it already is writes nothing. A closed board takes no change but its reopening.
   * @param {Asker} by @param {string} boardId @param {Record<string,unknown>} body
   */
  changeBoard:(by,boardId,body)=>inCompany(by,async db=>{
   const asked=['name','description','visibility','closed',...Object.keys(settingColumns)].filter(field=>body[field]!==undefined);
   const [field]=asked;
   const access=await boardFor(db,by,boardId,field==='name'||field==='description'?'member':'admin',{closed:field==='closed'&&body.closed===false});
   if(asked.length!==1) throw new Refused(400,'oneChange');
   /** @param {string} column @param {unknown} value @param {unknown} was @param {string} kind */
   const set=async(column,value,was,kind)=>{
    if(value===was) return;
    await db.query(`update plan_board.boards set ${column}=$2 where id=$1`,[access.id,value]);
    await recordActivity(db,by,{board:access.id,kind,before:{[field]:was},after:{[field]:value}});
   };
   if(field==='name') {
    // Its spaces folded, as a board's name is when it is made (app.mjs boardName).
    const name=boardNameOf(body.name);
    await set('name',name,access.name,'board.renamed');
    return {id:access.id,name};
   }
   if(field==='description') {
    if(typeof body.description!=='string'||[...body.description].length>16384) throw new Refused(400,'descriptionInvalid');
    const description=body.description.trim();
    await set('description',description,access.description,'board.described');
    return {id:access.id,description};
   }
   if(field==='visibility') {
    if(typeof body.visibility!=='string'||!visibilities.includes(/** @type {any} */(body.visibility))) throw new Refused(400,'visibilityInvalid');
    await set('visibility',body.visibility,access.visibility,'board.visibility');
    return {id:access.id,visibility:body.visibility};
   }
   if(field==='closed') {
    if(typeof body.closed!=='boolean') throw new Refused(400,'closedInvalid');
    if(body.closed!==access.closed) {
     await db.query(`update plan_board.boards set closed_at=${body.closed?'now()':'null'} where id=$1`,[access.id]);
     await recordActivity(db,by,{board:access.id,kind:body.closed?'board.closed':'board.reopened',before:{closed:access.closed},after:{closed:body.closed}});
    }
    return {id:access.id,closed:body.closed};
   }
   const value=body[field];
   if(!/** @type {readonly unknown[]} */(boardSettings[/** @type {keyof typeof boardSettings} */(field)]).includes(value)) throw new Refused(400,'settingInvalid');
   await set(settingColumns[/** @type {keyof typeof settingColumns} */(field)],value,access.settings[/** @type {keyof Settings} */(field)],'board.setting');
   return {id:access.id,[field]:value};
  }),

  /**
   * The person's star on a board they read (#1381): their own, so a starred board comes first in their list of boards.
   * It writes no activity. @param {Asker} by @param {string} boardId @param {{starred?:unknown}} body
   */
  star:(by,boardId,body)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const access=await readBoard(db,by,boardId);
   if(typeof body.starred!=='boolean') throw new Refused(400,'starredInvalid');
   if(body.starred) await db.query('insert into plan_board.board_stars(company_id,board_id,person_id) values ($1,$2,$3) on conflict do nothing',[by.company,access.id,by.person]);
   else await db.query('delete from plan_board.board_stars where board_id=$1 and person_id=$2',[access.id,by.person]);
   return {id:access.id,starred:body.starred};
  }),
  /**
   * Whether the person watches a board they read (#1381), for the notifications a later ticket of #1365 sends: their own,
   * and an activity entry, as watching a list is. @param {Asker} by @param {string} boardId @param {{watching?:unknown}} body
   */
  watchBoard:(by,boardId,body)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const access=await readBoard(db,by,boardId,{lock:true});
   if(typeof body.watching!=='boolean') throw new Refused(400,'watchingInvalid');
   const changed=body.watching
    ?await db.query('insert into plan_board.board_watchers(company_id,board_id,person_id) values ($1,$2,$3) on conflict do nothing returning board_id',[by.company,access.id,by.person])
    :await db.query('delete from plan_board.board_watchers where board_id=$1 and person_id=$2 returning board_id',[access.id,by.person]);
   if(changed.length) await recordActivity(db,by,{board:access.id,kind:body.watching?'board.watched':'board.unwatched',before:{watching:!body.watching},after:{watching:body.watching}});
   return {id:access.id,watching:body.watching};
  }),

  /**
   * A copy of a board the person reads (#1381), by the name and visibility given, its maker its first Admin: its
   * description and settings, its open lists in order with what is set on each, and, unless `cards` is false, each one's
   * open Plan cards. Archived items stay behind. Each list and card made is an activity entry of the copy, naming what it
   * was copied from. @param {Asker} by @param {string} boardId @param {{name?:unknown,visibility?:unknown,cards?:unknown}} body
   * @returns {Promise<Board>}
   */
  copyBoard:(by,boardId,body)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   // Locked, so a change made to the board meanwhile is copied whole or not at all.
   const source=await readBoard(db,by,boardId,{lock:true});
   const name=boardNameOf(body.name);
   // A copy is seen by whom its board is seen unless another audience is chosen: a private board's copy stays private.
   const visibility=body.visibility??source.visibility;
   if(typeof visibility!=='string'||!visibilities.includes(/** @type {any} */(visibility))) throw new Refused(400,'visibilityInvalid');
   if(body.cards!==undefined&&typeof body.cards!=='boolean') throw new Refused(400,'cardsInvalid');
   const keepCards=body.cards!==false;
   const columns=['description',...Object.values(settingColumns)].join(',');
   const [row]=await db.query(`insert into plan_board.boards(company_id,name,made_by,visibility,${columns})
    select company_id,$2,$3,$4,${columns} from plan_board.boards where id=$1 returning id,name,made_at,visibility`,[source.id,name,by.person,visibility]);
   await db.query("insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,'admin',$3)",[by.company,row.id,by.person]);
   await recordActivity(db,by,{board:row.id,kind:'board.created',after:{name,visibility,copiedFrom:source.id,cards:keepCards}});
   for(const list of await db.query('select id from plan_board.lists where board_id=$1 and archived_at is null order by pinned desc,position,created_at,id',[source.id])) {
    const [copy]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,colour,collapsed,pinned,card_limit,created_by)
     select company_id,$2,name,position,colour,collapsed,pinned,card_limit,$3 from plan_board.lists where id=$1 returning ${listColumns}`,[list.id,row.id,by.person]);
    await recordActivity(db,by,{board:row.id,list:copy.id,kind:'list.created',after:{name:copy.name,position:copy.position,copiedFrom:list.id}});
    if(!keepCards) continue;
    for(const original of await db.query('select id from plan_board.cards where list_id=$1 and archived_at is null order by position,created_at,id',[list.id])) {
     const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,due_at,complete,created_by)
      select company_id,$2,$3,name,position,due_at,complete,$4 from plan_board.cards where id=$1 returning ${cardColumns}`,[original.id,row.id,copy.id,by.person]);
     await recordActivity(db,by,{board:row.id,list:copy.id,card:card.id,kind:'card.created',after:{name:card.name,list:copy.id,position:card.position,copiedFrom:original.id}});
    }
   }
   return boardOf(row,roleOn(by,'admin'));
  }),
  /**
   * A closed board deleted for good by one of its Admins (#1381), with its lists, Plan cards and activity: 409 notClosed
   * for one still open. Whoever has it open is told, and their page says it is gone. @param {Asker} by @param {string} boardId
   */
  deleteBoard:(by,boardId)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin',{closed:true});
   if(!access.closed) throw new Refused(409,'notClosed');
   // The entry's row goes with the board, but its change reaches the pages open on it after the commit.
   await recordActivity(db,by,{board:access.id,kind:'board.deleted',before:{name:access.name}});
   // Its attachments' files go with it: listed for gtmworks's worker to delete from storage, in this transaction (#1375).
   const files=await db.query('select file from plan_board.attachments where board_id=$1 and file is not null',[access.id]);
   await db.query('delete from plan_board.boards where id=$1',[access.id]);
   await listDropped(db,by.company,files.map(one=>one.file));
   return {id:access.id};
  }),
  /**
   * A Member of the Company joins a board whose Company editing is on (#1381) as its Member, without asking: the role
   * they already act in there. @param {Asker} by @param {string} boardId
   */
  joinBoard:(by,boardId)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const access=await boardFor(db,by,boardId,'member');
   if(access.member) throw new Refused(409,'alreadyMember');
   // Joining unasked is what Company editing gives: a board without it, or a private one, is joined by invitation alone,
   // a Company Administrator's included. The join makes a Member, whatever else the person acts as there.
   if(!access.settings.companyEditing||access.visibility==='private') throw new Refused(403,'readOnly');
   const role='member';
   await db.query('insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$3)',[by.company,access.id,by.person,role]);
   await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,by.person]);
   await recordActivity(db,by,{board:access.id,kind:'member.joined',after:{person:by.person,role}});
   return {board:access.id,role};
  }),

  /**
   * A board's archived items (#1381), newest first: its archived Plan cards, each with its list, and its archived lists,
   * each with how many open cards it holds; with `q`, those whose name holds it, in any case.
   * @param {Asker} by @param {string} boardId @param {string} [q]
   */
  archived:(by,boardId,q='')=>inCompany(by,async db=>{
   const access=await readBoard(db,by,boardId);
   const said=q.replace(/\s+/g,' ').trim();
   // A mirror (#1379) has no name of its own: it comes with the card it shows, as the person may see it.
   const cards=await mirrored(db,by,await db.query(`select c.id,c.name,c.mirror_of as "mirrorOf",c.list_id as list,l.name as "listName",c.archived_at as "archivedAt",l.archived_at is not null as "listArchived"
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is not null and ($2='' or strpos(lower(c.name),lower($2))>0)
    order by c.archived_at desc,c.id limit 1000`,[access.id,said]));
   const lists=await db.query(`select l.id,l.name,l.archived_at as "archivedAt",(select count(*)::int from plan_board.cards c where c.list_id=l.id and c.archived_at is null) as cards
    from plan_board.lists l where l.board_id=$1 and l.archived_at is not null and ($2='' or strpos(lower(l.name),lower($2))>0) order by l.archived_at desc,l.id limit 1000`,[access.id,said]);
   return {cards,lists};
  },{snapshot:true}),
  /**
   * One act on items of a board's archive (#1381), by its Members and Admins: archived lists restored, archived Plan
   * cards restored or deleted for good, one or many at once (at most 1000). An item no longer in the archive is left as
   * it is; a card whose list is still archived is not restored (its list first), and is named in `waiting`. Lists are
   * restored before cards, so a card and its list restored together both come back. Each item is an activity entry.
   * @param {Asker} by @param {string} boardId @param {{act?:unknown,cards?:unknown,lists?:unknown}} body
   */
  archivedAct:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'member');
   if(body.act!=='restore'&&body.act!=='delete') throw new Refused(400,'actInvalid');
   const ids=(/** @type {unknown} */ value)=>{
    if(value===undefined) return [];
    if(!Array.isArray(value)||value.length>1000||!value.every(one=>typeof one==='string'&&uuid.test(one))) throw new Refused(400,'itemsInvalid');
    return [...new Set(value.map(one=>/** @type {string} */(one).toLowerCase()))];
   };
   const cardIds=ids(body.cards), listIds=ids(body.lists);
   // A list leaves the board by its archive alone: it is restored, never deleted.
   if(body.act==='delete'&&listIds.length) throw new Refused(400,'actInvalid');
   if(!cardIds.length&&!listIds.length) throw new Refused(400,'itemsInvalid');
   const lists=listIds.length?await db.query(`update plan_board.lists set archived_at=null where board_id=$1 and id=any($2::uuid[]) and archived_at is not null returning id,position`,[access.id,listIds]):[];
   for(const list of lists) await recordActivity(db,by,{board:access.id,list:list.id,kind:'list.restored',before:{archived:true},after:{archived:false}});
   const found=cardIds.length?await db.query(`select c.id,c.name,c.list_id as list,c.position,l.archived_at is not null as "listArchived" from plan_board.cards c
    join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.id=any($2::uuid[]) and c.archived_at is not null order by c.position,c.id`,[access.id,cardIds]):[];
   const done=[], waiting=[];
   for(const card of found) {
    if(body.act==='delete') {
     // Written before the card goes, while its mirrors (#1379), which go with it, still name it, so their boards are told.
     await recordActivity(db,by,{board:access.id,list:card.list,card:card.id,kind:'card.deleted',before:{name:card.name,list:card.list}});
     // Its attachments' files go with it, listed for gtmworks's worker to delete from storage (#1375).
     const files=await db.query('select file from plan_board.attachments where card_id=$1 and file is not null',[card.id]);
     await db.query('delete from plan_board.cards where id=$1',[card.id]);
     await listDropped(db,by.company,files.map(one=>one.file));
     done.push({id:card.id});
    } else if(card.listArchived) waiting.push(card.id);
    else {
     await db.query('update plan_board.cards set archived_at=null where id=$1',[card.id]);
     await recordActivity(db,by,{board:access.id,list:card.list,card:card.id,kind:'card.restored',before:{archived:true},after:{archived:false,list:card.list,position:card.position}});
     done.push({id:card.id,list:card.list});
    }
   }
   // A card restored between others, or several restored at one place, may stand too close to tell apart.
   if(body.act==='restore') for(const list of new Set(done.map(card=>/** @type {string} */(card.list)))) await spread(db,'cards',list);
   if(body.act==='restore'&&lists.length) await spread(db,'lists',access.id);
   return {act:body.act,lists:lists.map(list=>list.id),cards:done.map(card=>card.id),waiting};
  }),

  /**
   * The board's invite link, made by an Admin with the role it gives (Member or Observer), or its role changed. Its
   * address stays while it lives. @param {Asker} by @param {string} boardId @param {{role?:unknown}} body
   */
  setLink:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const role=roleOf(body.role,['member','observer']);
   const [was]=await db.query('select token,role from plan_board.invite_links where board_id=$1',[access.id]);
   if(was?.role===role) return was;
   const [link]=await db.query(`insert into plan_board.invite_links(company_id,board_id,token,role,made_by) values($1,$2,$3,$4,$5)
    on conflict (board_id) do update set role=excluded.role returning token,role`,[by.company,access.id,newToken(),role,by.person]);
   await recordActivity(db,by,{board:access.id,kind:'link.made',before:was?{role:was.role}:null,after:{role}});
   return link;
  }),
  /** The board's invite link deleted by an Admin: its address leads nowhere from now on. @param {Asker} by @param {string} boardId */
  deleteLink:(by,boardId)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const [gone]=await db.query('delete from plan_board.invite_links where board_id=$1 returning role',[access.id]);
   if(!gone) throw notFound();
   await recordActivity(db,by,{board:access.id,kind:'link.deleted',before:{role:gone.role}});
   return {};
  }),

  /**
   * What an invite link of the Company leads to: the board's name and the role it gives the person who opened it (a
   * Viewer of the Company an Observer), whether they are on it already and whether it is closed; the missing page for an address that is
   * no live link. @param {Asker} by @param {string} token
   */
  invitation:(by,token)=>inCompany(by,async db=>{
   const [link]=await db.query(`select l.board_id as board,b.name,l.role,m.role as member,b.closed_at is not null as closed from plan_board.invite_links l join plan_board.boards b on b.id=l.board_id
    left join plan_board.members m on m.board_id=l.board_id and m.person_id=$3::uuid where l.token=$1 and l.company_id=$2`,[String(token),by.company,by.person||null]);
   if(!link||!by.person||by.role===guest) throw notFound();
   return {board:link.board,name:link.name,role:actingRole(by.role,link.role),member:Boolean(link.member),closed:link.closed};
  }),
  /**
   * The person joins a board by its invite link, with the role it gives (a Viewer of the Company as an Observer). One
   * already on it keeps their role. @param {Asker} by @param {string} token
   */
  join:(by,token)=>inCompany(by,async db=>{
   const linked='select board_id as board,role from plan_board.invite_links where token=$1 and company_id=$2';
   const [found]=await db.query(linked,[String(token),by.company]);
   // A board's invite link is the Company's Members' alone (#1370); a Guest is invited by an Admin (#1371).
   if(!found||!by.person||by.role===guest) throw notFound();
   const [locked]=await db.query('select closed_at from plan_board.boards where id=$1 for update',[found.board]);
   // Deleted since its link was read.
   if(!locked) throw notFound();
   db.took(found.board);
   // A closed board takes no one new by its link until it is reopened.
   if(locked.closed_at) throw new Refused(409,'boardClosed');
   // Read again under the board's lock: a link deleted or given another role while this waited is the one there is now.
   const [link]=await db.query(linked,[String(token),by.company]);
   if(!link) throw notFound();
   const role=cappedRole(by.role,link.role);
   const [made]=await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$3)
    on conflict (board_id,person_id) do nothing returning role`,[by.company,link.board,by.person,role]);
   if(made) {
    await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[link.board,by.person]);
    await recordActivity(db,by,{board:link.board,kind:'member.joined',after:{person:by.person,role}});
   }
   return {board:link.board};
  }),

  /**
   * A Member of the Company asks to be on a board they are not on, the board's Admins to answer. A private board can
   * be asked by its address, with nothing of it shown. @param {Asker} by @param {string} boardId
   */
  ask:(by,boardId)=>inCompany(by,async db=>{
   if(!by.person||by.role===guest) throw notFound();
   const access=await accessOf(db,by,boardId,{lock:true});
   if(access.member) throw new Refused(409,'alreadyMember');
   // A closed board is asked to join once it is reopened.
   if(access.closed) throw new Refused(409,'boardClosed');
   const [asked]=await db.query(`insert into plan_board.join_requests(company_id,board_id,person_id) values($1,$2,$3)
    on conflict (board_id,person_id) do nothing returning person_id`,[by.company,access.id,by.person]);
   if(asked) await recordActivity(db,by,{board:access.id,kind:'join.asked',after:{person:by.person}});
   return {asked:true};
  }),
  /**
   * An Admin answers a request to join: approved with a role (a Viewer of the Company an Observer only), or declined.
   * @param {Asker} by @param {string} boardId @param {string} personId @param {{role?:unknown}|null} approved null declines
   */
  answer:(by,boardId,personId,approved)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const [asked]=await db.query(`select r.person_id as id,p.name,p.role as "companyRole" from plan_board.join_requests r
    left join plan_board.people p on p.person_id=r.person_id and p.company_id=$3 where r.board_id=$1 and r.person_id=$2`,[access.id,idOf(personId),by.company]);
   if(!asked) throw notFound();
   if(!approved) {
    await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,asked.id]);
    await recordActivity(db,by,{board:access.id,kind:'join.declined',before:{person:asked.id}});
    return {id:asked.id};
   }
   // One who has since left the Company can no longer be put on its board.
   if(!asked.companyRole) throw new Refused(404,'noSuchPerson');
   const role=roleOf(approved.role);
   if(cappedRole(asked.companyRole,role)!==role) throw roleRefused(asked.companyRole);
   await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,asked.id]);
   await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$5)
    on conflict (board_id,person_id) do nothing`,[by.company,access.id,asked.id,role,by.person]);
   await recordActivity(db,by,{board:access.id,kind:'member.added',after:{person:asked.id,role}});
   return {id:asked.id,name:asked.name,role,companyRole:asked.companyRole};
  }),

  // ---------- Guests from outside the Company (#1371) ----------

  /**
   * A person who is nobody in the Company invited to the board by an Admin, by their email, as a Member or an Observer
   * (never an Admin): gtmworks makes a Guest link for it (public.plan_board_guest_link), and the board and role it gives
   * are kept here until it is claimed. The link's address is answered once, to be copied, and kept nowhere.
   * @param {Asker} by @param {string} boardId @param {{email?:unknown,role?:unknown}} body
   */
  inviteGuest:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   if(body.role==='admin') throw new Refused(400,'guestNotAdmin');
   const role=roleOf(body.role,['member','observer']);
   const email=emailOf(body.email);
   const [known]=await db.query('select 1 from plan_board.people where email=$1 and company_id=$2',[email,by.company]);
   if(known) throw new Refused(409,'personInCompany');
   const secret=newLinkSecret();
   let link;
   try { [{link}]=await db.query('select public.plan_board_guest_link($1,$2,$3,$4) as link',[by.company,by.person,email,linkHash(secret)]); }
   catch(error) { if(/** @type {{code?:string}} */(error).code==='42501') throw new Refused(403,'adminOnly'); throw error; }
   await db.query('insert into plan_board.guest_invitations(link_id,company_id,board_id,role,email,made_by) values($1,$2,$3,$4,$5,$6)',[link,by.company,access.id,role,email,by.person]);
   await recordActivity(db,by,{board:access.id,kind:'guest.invited',after:{email,role}});
   return {email,role,link:`/join#code=${secret}`};
  }),

  /**
   * A Guest arrives: every board a Guest link they claimed was made for that they are not on yet, they are put on with
   * the role it gives, each in that board's activity as their joining. Asked on each of their requests, before it is
   * answered, so they land on their boards. @param {Asker} by
   */
  arrived:by=>inCompany(by,async db=>{
   if(by.role!==guest||!by.person) return [];
   await guestLock(db,by.person);
   // A board they were on before their Guest standing began (as a Member of the Company since removed) is not theirs as a
   // Guest: they are taken off it, and are on the boards they were invited to or added to as a Guest alone.
   // The start is compared in the database alone: read into JavaScript it would lose its microseconds.
   const since=`(select g.guest_since from plan_board.people g where g.person_id=$1 and g.company_id=$2 and g.role='guest')`;
   const [standing]=await db.query(`select ${since} is not null as guest`,[by.person,by.company]);
   if(!standing.guest) return [];
   const stale=await db.query(`select board_id as board from plan_board.members where person_id=$1 and company_id=$2 and added_at<${since} order by board_id`,[by.person,by.company]);
   for(const {board} of stale) {
    await db.query('select id from plan_board.boards where id=$1 for update',[board]);
    db.took(board);
    const [gone]=await db.query(`delete from plan_board.members where board_id=$3 and person_id=$1 and company_id=$2 and added_at<${since} returning role`,[by.person,by.company,board]);
    if(gone) await recordActivity(db,by,{board,kind:'member.removed',before:{person:by.person,role:gone.role,guest:true}});
   }
   // So is an invitation claimed in an earlier standing of theirs and never settled (they became a Member before they
   // arrived): it goes, and only those claimed in this standing put them on a board.
   await db.query(`delete from plan_board.guest_invitations i using plan_board.guest_links l
    where l.id=i.link_id and l.used_by=$1 and i.company_id=$2 and l.used_at<${since}`,[by.person,by.company]);
   const waiting=await db.query(`select i.link_id as link,i.board_id as board,i.role from plan_board.guest_invitations i join plan_board.guest_links l on l.id=i.link_id
    where l.used_by=$1 and i.company_id=$2 order by i.board_id,i.made_at`,[by.person,by.company]);
   const joined=[];
   for(const one of waiting) {
    await db.query('select id from plan_board.boards where id=$1 for update',[one.board]);
    db.took(one.board);
    // Read again under the board's lock: one taken by a request beside this one is gone.
    const [still]=await db.query('delete from plan_board.guest_invitations where link_id=$1 returning role',[one.link]);
    if(!still) continue;
    const [made]=await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$3)
     on conflict (board_id,person_id) do nothing returning role`,[by.company,one.board,by.person,still.role]);
    if(!made) continue;
    await recordActivity(db,by,{board:one.board,kind:'member.joined',after:{person:by.person,role:still.role,guest:true}});
    joined.push(one.board);
   }
   return joined;
  }),

  /**
   * The Company's Guests, for a Company Administrator: each with the boards they are on and their role there.
   * @param {Asker} by
   */
  guests:by=>inCompany(by,async db=>{
   if(by.role!=='owner') throw new Refused(403,'adminOnly');
   const guests=await db.query(`select p.person_id as id,p.name from plan_board.people p where p.company_id=$1 and p.role='guest' order by p.name,p.person_id`,[by.company]);
   const boards=await db.query(`select m.person_id as person,b.id,b.name,m.role from plan_board.members m join plan_board.boards b on b.id=m.board_id
    where m.company_id=$1 and m.person_id=any($2::uuid[]) order by b.made_at,b.id`,[by.company,guests.map(one=>one.id)]);
   return guests.map(one=>({...one,boards:boards.filter(board=>board.person===one.id).map(({id,name,role})=>({id,name,role}))}));
  }),

  /**
   * A Guest removed by a Company Administrator: taken off every board of the Company, each in that board's activity, and
   * their Guest standing ended in gtmworks in the same transaction (public.plan_board_end_guest), so the gate lets them in
   * nowhere and closes their sockets. @param {Asker} by @param {string} personId
   */
  removeGuest:(by,personId)=>inCompany(by,async db=>{
   if(by.role!=='owner') throw new Refused(403,'adminOnly');
   const [found]=await db.query(`select person_id as id,email from plan_board.people where person_id=$1 and company_id=$2 and role='guest'`,[idOf(personId),by.company]);
   if(!found) throw notFound();
   // Arrivals for them wait until this ends, so none adds a board after the boards are read here.
   await guestLock(db,found.id);
   const on=await db.query('select board_id as board from plan_board.members where person_id=$1 and company_id=$2 order by board_id',[found.id,by.company]);
   for(const {board} of on) {
    await db.query('select id from plan_board.boards where id=$1 for update',[board]);
    db.took(board);
    const [gone]=await db.query('delete from plan_board.members where board_id=$1 and person_id=$2 returning role',[board,found.id]);
    if(gone) await recordActivity(db,by,{board,kind:'member.removed',before:{person:found.id,role:gone.role,guest:true}});
   }
   // Invitations still waiting for them, by a link they claimed or one sent to their email, go too: gtmworks cancels those
   // links with the standing, and a later Guest link puts them on its own board alone.
   await db.query(`delete from plan_board.guest_invitations where company_id=$1
    and (email=$2 or link_id in (select id from plan_board.guest_links where used_by=$3))`,[by.company,found.email,found.id]);
   // Made a Member while this ran, they are no Guest to remove: the refusal rolls back every board taken from them here.
   try { await db.query('select public.plan_board_end_guest($1,$2,$3)',[by.company,found.id,by.person]); }
   catch(error) {
    const code=/** @type {{code?:string}} */(error).code;
    if(code==='42501') throw new Refused(403,'adminOnly');
    if(code==='P0002') throw notFound();
    throw error;
   }
   return {id:found.id};
  }),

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
     const gone=await client.query(`delete from plan_board.boards b using public.addon_erasures e
      where e.id=$1 and b.company_id=e.company_id and b.made_at<=e.requested_at`,[id]);
     await client.query(`with gone as (delete from plan_board.sticker_uploads s using public.addon_erasures e
      where e.id=$1 and s.company_id=e.company_id and s.created_at<=e.requested_at returning s.company_id,s.file)
      insert into public.plan_board_file_drops(company_id,file) select company_id,file from gone on conflict do nothing`,[id]);
     // The people's own choices made before the request go with them, by the same cutoff (#1372); one set after it stays.
     await client.query(`delete from plan_board.person_settings s using public.addon_erasures e
      where e.id=$1 and s.company_id=e.company_id and s.set_at<=e.requested_at`,[id]);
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
  end:()=>pool.end(),
 };
}
