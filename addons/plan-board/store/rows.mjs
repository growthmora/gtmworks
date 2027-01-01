import { roleOf } from '../public/card-role.mjs';
import { guest, uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { accessOf, memberReads } from './access.mjs';

// How the store reads its rows for the page (#1368, #1372, #1375, #1379, #1701): the columns of a list, a Plan card and
// a label, a card as the page draws it, a mirror's card as its reader may see it, and a name, a date and a card's
// place in the activity as each write takes them.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** A name as kept: trimmed, its lines joined (a Plan card's name is one line), and within its length. @param {unknown} value @param {number} longest */
export function nameOf(value,longest) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s*[\r\n]+\s*/g,' ').trim();
 if(!name) throw new Refused(400,'nameMissing');
 if([...name].length>longest) throw new Refused(400,'nameTooLong');
 return name;
}

export const listColumns='l.id,l.name,l.position,l.archived_at as "archivedAt",l.colour,l.collapsed,l.pinned,l.card_limit as "cardLimit"';
/** An instant as the API sends it, written in SQL: ISO 8601 in UTC to the millisecond, as Date#toISOString writes it. @param {string} column */
const isoSql=column=>`to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
/** A Plan card's dates' columns: what a copy of a card carries with it, all of them or none (#4178). */
export const dateColumns='start_at,due_at,complete,repeat,repeat_zone,repeat_from,reminder';
/** A Plan card's location's columns (#1389, store/map.mjs), set together or none: what a copy of a card carries with it. */
export const locationColumns='location_name,location_address,location_lat,location_lng';
/** A Plan card `c`'s location as the page reads it, or null. */
const locationRead="case when c.location_lat is null then null else json_build_object('name',c.location_name,'address',c.location_address,'lat',c.location_lat,'lng',c.location_lng) end as location";
/** The channels of a Plan card `c`'s newest submission, each a row `x` in its place (#5556, #5837). */
const newestContent=`(select s.channels from plan_board.content_submissions s where s.card_id=c.id order by s.version desc limit 1) n,jsonb_array_elements(n.channels) with ordinality x`;
/**
 * A Plan card `c`'s voters in the order they voted (#1379), as its reader may see them (#2825): on a board whose Voting
 * hides the votes until a person votes (#2449, `votes_hidden`), someone who has not voted on the card reads none, so the
 * setting holds in every card and board read as it does on screen; once they vote they read every voter. The reader is
 * the transaction's (frame.mjs, `plan_board.reader`); a read with none (a visitor, the Add-on's own work) reads none there.
 */
const votersRead=`case when (select b.votes_hidden from plan_board.boards b where b.id=c.board_id)
  and not exists(select 1 from plan_board.card_votes v where v.card_id=c.id and v.person_id::text=current_setting('plan_board.reader',true))
 then '{}' else coalesce((select array_agg(v.person_id order by v.voted_at,v.person_id) from plan_board.card_votes v where v.card_id=c.id),'{}') end as voters`;
// A Plan card as the page draws it: its place, its name, its dates, the people and labels on it (#1372), its
// description (#1373), its checklists in their order, each with its items in theirs, ticked or not, with an item's own
// member and due date (#1374), and its attachments, newest first, its cover (an attachment, a colour or a library photo,
// #1775) and the stickers on its front, in the order they were placed (#1375). With its number on the board, whether it
// is a template, the card it mirrors and who voted on it (#1379). With how many comments it has, for its front's badge
// (#1378). With its value of each of its board's Custom
// Fields, by the field's id (#1386): a text, a number written as text, a date, true for a ticked checkbox, or an option's id.
// With the piece it is a channel of, and the channels it was last submitted for, each its name and its platform, or null
// (#5556, store/pieces.mjs), and the platforms of its newest submission, each once (#5837, store/content.mjs), and which of its attachments its Content
// section or any version of it holds (#5840), which the page shows there and not among the rest.
// With its location, or null (#1389, store/map.mjs). Its members are those who read its board now (#1698, memberReads).
export const cardColumns=`c.id,c.list_id as "list",c.name,c.position,c.start_at as "start",c.due_at as "due",c.complete,
 ${locationRead},
 c.repeat,c.reminder,c.description,c.number,c.template,c.mirror_of as "mirrorOf",c.piece,
 case when c.piece is null then null else (select json_agg(json_build_object('name',x.value->>'name','platform',x.value->>'platform') order by x.ordinality) from ${newestContent}) end as channels,
 coalesce((select json_agg(p.platform order by p.place) from (select x.value->>'platform' as platform,min(x.ordinality) as place from ${newestContent} where x.value?'platform' group by 1) p),'[]') as platforms,
 coalesce((select array_agg(distinct f.id) from (select unnest(s.attachments) as id from plan_board.content_submissions s where s.card_id=c.id
  union all select unnest(x.attachments) from plan_board.content_channels x where x.card_id=c.id) f),'{}') as "contentFiles",
 (select count(*)::int from plan_board.comments k where k.card_id=c.id) as comments,
 ${votersRead},
 coalesce((select json_object_agg(v.field_id,coalesce(to_json(v.text_value),to_json(v.number_value::text),to_json(${isoSql('v.date_value')}),to_json(v.checked),to_json(v.option_id)))
  from plan_board.card_field_values v where v.card_id=c.id),'{}'::json) as fields,
 coalesce((select array_agg(m.person_id order by m.added_at,m.person_id) from plan_board.card_members m where m.card_id=c.id and ${memberReads('c')}),'{}') as members,
 coalesce((select array_agg(x.label_id order by l.created_at,l.id) from plan_board.card_labels x join plan_board.labels l on l.id=x.label_id where x.card_id=c.id),'{}') as labels,
 coalesce((select json_agg(json_build_object('id',k.id,'name',k.name,'position',k.position,'items',
  coalesce((select json_agg(json_build_object('id',i.id,'name',i.name,'position',i.position,'checked',i.checked,'member',i.person_id,'due',${isoSql('i.due_at')})
   order by i.position,i.created_at,i.id) from plan_board.checklist_items i where i.checklist_id=k.id),'[]'::json)) order by k.position,k.created_at,k.id)
  from plan_board.checklists k where k.card_id=c.id),'[]'::json) as checklists,
 coalesce((select json_agg(json_build_object('id',a.id,'name',a.name,'file',a.file,'type',a.type,'size',a.size,'url',a.url,'by',a.created_by,'at',a.created_at)
  order by a.created_at desc,a.id) from plan_board.attachments a where a.card_id=c.id),'[]') as attachments,
 case when c.cover_attachment is null and c.cover_colour is null and c.cover_photo is null then null
  else jsonb_build_object('attachment',c.cover_attachment,'colour',c.cover_colour,'size',c.cover_size)
   || case when c.cover_photo is null then '{}'::jsonb else jsonb_build_object('photo',c.cover_photo) end end as cover,
 coalesce((select json_agg(json_build_object('id',s.id,'sticker',s.sticker,'file',(select u.file from plan_board.sticker_uploads u where u.id=s.upload),
  'x',s.x,'y',s.y,'rotate',s.rotate) order by s.placed_at,s.id) from plan_board.card_stickers s where s.card_id=c.id),'[]') as stickers`;
export const labelColumns='id,name,colour';
/** A date as the API sends it: ISO 8601 or null. @param {Date|null} at */
export const iso=at=>at?at.toISOString():null;
/**
 * A request key, as a write's body names it (a copy's, #1814; a comment's, #3522): a uuid, none when the body has none
 * (an older page), or null when it is not a uuid.
 * @param {unknown} value
 */
export const requestOf=value=>value===undefined||value===null?'':typeof value==='string'&&uuid.test(value)?value.toLowerCase():null;
/** An attachment row as the API sends it. @param {any} row */
export const attachmentOf=row=>({...row,size:row.size===null?null:Number(row.size),at:new Date(row.at).toISOString()});
/** A card row with its dates as the API sends them. @param {any} card */
export const cardOf=card=>({...card,start:iso(card.start),due:iso(card.due),attachments:(card.attachments??[]).map(attachmentOf)});
/**
 * The cards of a board as the person sees them, each mirror card with the card it shows (#1379): that card's name, its
 * labels, its due date, its location (#1389) and where it is, read live, when the person reads that card's board; and
 * nothing of it but that it is hidden when they do not. A hidden mirror names no card (#1688): `mirrorOf` is true, so
 * two of them cannot be told to show one card. @param {Connection} db @param {Asker} by @param {any[]} cards
 */
export async function mirrored(db,by,cards) {
 const shown=[...new Set(cards.filter(card=>card.mirrorOf).map(card=>card.mirrorOf))];
 if(!shown.length) return cards;
 const sources=await db.query(`select c.id,c.board_id as board,b.name as "boardName",c.name,c.number,c.due_at as due,c.complete,c.archived_at is not null as archived,
  ${locationRead},
  coalesce((select json_agg(json_build_object('name',l.name,'colour',l.colour) order by l.created_at,l.id) from plan_board.card_labels x join plan_board.labels l on l.id=x.label_id where x.card_id=c.id),'[]') as labels
  from plan_board.cards c join plan_board.boards b on b.id=c.board_id where c.id=any($1::uuid[])`,[shown]);
 /** @type {Map<string,boolean>} */
 const reads=new Map();
 for(const board of new Set(sources.map(source=>source.board))) reads.set(board,(await accessOf(db,by,board)).reads);
 const views=new Map(sources.map(source=>[source.id,reads.get(source.board)?{...source,due:iso(source.due),hidden:false}:{hidden:true}]));
 return cards.map(card=>{
  if(!card.mirrorOf) return card;
  const mirror=views.get(card.mirrorOf)??{hidden:true};
  return {...card,mirrorOf:mirror.hidden?true:card.mirrorOf,mirror};
 });
}
/**
 * The cards of a board as the person sees them, each link to a Plan board of the Company (#1378, card-role.mjs) with
 * that board: its name when the person reads it, and nothing of it but that it is hidden when they do not. A link to an
 * address shaped like a board's that is no board of the Company is a link card like any other, with no `linked`.
 * @param {Connection} db @param {Asker} by @param {any[]} cards
 */
export async function linked(db,by,cards) {
 const boards=new Map(cards.map(card=>[card.id,card.mirrorOf?null:roleOf(card.name)]).filter(([,role])=>role?.role==='board').map(([id,role])=>[id,/** @type {any} */(role).board]));
 if(!boards.size) return cards;
 const found=await db.query('select id,name from plan_board.boards where id=any($1::uuid[]) and company_id=$2',[[...new Set(boards.values())],by.company]);
 /** @type {Map<string,{board:string,name?:string,hidden:boolean}>} */
 const views=new Map();
 for(const board of found) {
  // The name comes from the same read that says whether the person reads the board. Someone outside the Company (a
  // Guest, a visitor to a public board) is told nothing of a board they do not read, as if it were not there (#1371).
  const access=await accessOf(db,by,board.id);
  if(access.reads) views.set(board.id,{board:board.id,name:access.name,hidden:false});
  else if(by.role!==guest&&by.role!=='visitor') views.set(board.id,{board:board.id,hidden:true});
 }
 return cards.map(card=>boards.has(card.id)&&views.has(boards.get(card.id))?{...card,linked:views.get(boards.get(card.id))}:card);
}
/** A date a person set: an ISO 8601 instant with its offset (Z or ±hh:mm, so it names one instant wherever the Add-on runs), or null to take it off. @param {unknown} value @param {string} reason */
export function dateOf(value,reason) {
 if(value===null) return null;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Refused(400,reason);
 const at=new Date(value);
 if(Number.isNaN(at.getTime())) throw new Refused(400,reason);
 return at;
}

/** What a change to a Plan card is about, for its activity entry. @param {{board:string,list:string,id:string}} card */
export const aboutCard=card=>({board:card.board,list:card.list,card:card.id});
/** Two dates the same instant, or both missing. @param {Date|null} a @param {Date|null} b */
export const sameDate=(a,b)=>(a?.getTime()??null)===(b?.getTime()??null);
/** A card row as the database holds it, the card it mirrors named by its id, for `mirrored` alone (#1688). @param {Connection} db @param {string} id */
export const cardRow=async(db,id)=>cardOf((await db.query(`select ${cardColumns} from plan_board.cards c where c.id=$1`,[id]))[0]);
/**
 * A card as the page draws it: a mirror names no card it shows (#1688), so a read of a card never tells its source's id
 * to someone who cannot see it. @param {Connection} db @param {string} id
 */
export const cardRead=async(db,id)=>{
 const card=await cardRow(db,id);
 return card.mirrorOf?{...card,mirrorOf:true}:card;
};
