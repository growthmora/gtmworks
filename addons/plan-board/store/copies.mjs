import { Refused } from '../refused.mjs';
import { agentOn, memberReads, readsBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { copyChannels } from './content-channels.mjs';
import { dateColumns, listColumns, locationColumns } from './rows.mjs';

// A Plan card's parts as they are copied, moved or mirrored with it (#1375, #1379, #1380, #1701): its files, its labels
// on the board it goes to, its checklists, the storage files the install deletes once nothing names them, and the copies
// it writes there (#1719).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** A file the gate stored for the request: its id, size and type (contract.mjs, fileHeaders). @typedef {{id:string,size:number,type:string}} Stored */
/**
 * A file the gate stored for the request, taken off the list of files to delete (public.plan_board_file_drops) in the
 * transaction that makes the row naming it (#1375). The gate listed it before storing it; gtmworks's worker deletes one
 * still listed ten minutes later, and once the worker has taken it, it is gone: the request is refused, and its row is not
 * made. @param {any} db @param {string} company @param {Stored} stored
 */
export async function takeFile(db,company,stored) {
 const taken=await db.query('delete from public.plan_board_file_drops where company_id=$1 and file=$2 and upload and taken_at is null returning file',[company,stored.id]);
 if(!taken.length) throw new Refused(409,'fileGone');
}
/**
 * Files whose rows this transaction deletes, listed for gtmworks's worker to delete from storage (#1375): with the rows,
 * or not at all. @param {any} db @param {string} company @param {string[]} files
 */
export async function listDropped(db,company,files) {
 if(files.length) await db.query(`insert into public.plan_board_file_drops(company_id,file) select $1,unnest($2::uuid[]) on conflict do nothing`,[company,files]);
}
/**
 * A file of the Company copied in the install's storage under a new id (#1719): its own file, whatever becomes of the
 * one it is copied from. The copy is written by gtmworks's worker (public.plan_board_file_writes,
 * lib/plan-board-files.mjs writeWaitingFiles), which deletes neither file before it is. A source that is itself a copy
 * not written yet is copied from its own source; one still waiting with its bytes is written first, and the copy after
 * it. Until then the Add-on answers the copy from where its source is. The source's own row waiting is held until this
 * transaction ends, so the worker cannot take it off, and then delete the file it names, before this copy names that file.
 * @param {Connection} db @param {string} company @param {string} source the file copied @param {string} file the copy's id
 */
export async function copyStored(db,company,source,file) {
 await db.query(`insert into public.plan_board_file_writes(company_id,file,source)
  select $1,$3,coalesce((select w.source from public.plan_board_file_writes w where w.company_id=$1 and w.file=$2 for share),$2::uuid)`,[company,source,file]);
}
/**
 * The ids of the description images a card's description names, each by its image's own address `](files/<id>)` (#1674):
 * what is copied with it and kept when a draft's images are discarded. The same id in a link elsewhere names nothing.
 * @param {string} description
 */
export const namedFiles=description=>[...new Set([...description.matchAll(/\]\(files\/([0-9a-f-]{36})\)/gi)].map(([,id])=>id.toLowerCase()))];
/**
 * A copied card's files (#1373): each of its source's that its description names copied as its own, its image copied in
 * the storage (#1719), and its description naming the copies, so it keeps its images whatever becomes of its source. A
 * file the description no longer names (an upload never saved, an image taken out of the text) is not copied (#1674).
 * No bytes are written here: the copy's write waits for gtmworks's worker (`copyStored`), so the board's lock the copy
 * holds covers its rows alone. @param {Connection} db @param {string} from @param {string} to @param {string} person
 */
export async function copyFiles(db,from,to,person) {
 const [{description}]=await db.query('select description from plan_board.cards where id=$1',[to]);
 const named=namedFiles(description);
 if(!named.length) return;
 // Held until the copy commits: the source card's files deleted meanwhile are listed to go only after the copies' writes
 // are there to hold them (plan_board_files_to_drop), or are not copied.
 const sources=await db.query('select id from plan_board.files where card_id=$1 and id=any($2::uuid[]) order by added_at,id for share',[from,named]);
 if(!sources.length) return;
 /** @type {Map<string,string>} */
 const copied=new Map();
 for(const {id} of sources) {
  const [copy]=await db.query(`insert into plan_board.files(company_id,board_id,card_id,name,type,size,added_by,added_at)
   select f.company_id,c.board_id,c.id,f.name,f.type,f.size,$3,f.added_at from plan_board.files f, plan_board.cards c where f.id=$1 and c.id=$2
   returning id,company_id as company`,[id,to,person]);
  await copyStored(db,copy.company,id,copy.id);
  copied.set(id,copy.id);
 }
 // Only an image's own address names a file of the card; the same id in a link elsewhere, or in text, is left as written.
 const renamed=description.replace(/\]\(files\/([0-9a-f-]{36})\)/gi,(/** @type {string} */ whole,/** @type {string} */ id)=>copied.has(id.toLowerCase())?`](files/${copied.get(id.toLowerCase())})`:whole);
 if(renamed!==description) await db.query('update plan_board.cards set description=$2 where id=$1',[to,renamed]);
}

/**
 * A card's attachments copied onto another card (#1375, #1655, #1788): each file with a stored copy of its own
 * (`copyStored`, #1719), so deleting the source card or its attachment never takes the copy's file, and each link by its
 * address, as it was attached by the person copying. @returns {Promise<Map<string,string>>} each source attachment's id
 * and its copy's
 * @param {Connection} db @param {string} company @param {string} from @param {string} to @param {string} person
 */
export async function copyAttachments(db,company,from,to,person) {
 /** @type {Map<string,string>} */
 const copied=new Map();
 for(const one of await db.query('select id,name,file,type,size,url,created_at from plan_board.attachments where card_id=$1 order by created_at,id for share',[from])) {
  const [made]=one.file
   ? await db.query(`insert into plan_board.attachments(company_id,board_id,card_id,name,file,type,size,created_by,created_at)
     select $1,c.board_id,c.id,$3,gen_random_uuid(),$4,$5,$6,$7 from plan_board.cards c where c.id=$2 returning id,file`,
     [company,to,one.name,one.type,one.size,person,one.created_at])
   : await db.query(`insert into plan_board.attachments(company_id,board_id,card_id,name,url,created_by,created_at)
     select $1,c.board_id,c.id,$3,$4,$5,$6 from plan_board.cards c where c.id=$2 returning id`,
     [company,to,one.name,one.url,person,one.created_at]);
  if(one.file) await copyStored(db,company,one.file,made.file);
  copied.set(one.id,made.id);
 }
 return copied;
}

/**
 * A card's stickers copied onto another card (#1375, #1655, #1788): gtmworks's own by their name or the person's upload,
 * where each stands and how it is turned, in the order it was placed and by whom.
 * @param {Connection} db @param {string} company @param {string} from @param {string} to
 */
export async function copyStickers(db,company,from,to) {
 // The uploads copied are held until the copy commits, as their deletion holds them first (#1788): a placement is not
 // added to a board the deletion did not lock and tell, and one deleted first is not copied.
 await db.query(`with held as (select id from plan_board.sticker_uploads where company_id=$1 and id in
   (select upload from plan_board.card_stickers where card_id=$2 and upload is not null) for share)
  insert into plan_board.card_stickers(company_id,board_id,card_id,sticker,upload,x,y,rotate,placed_by,placed_at)
  select $1,c.board_id,c.id,s.sticker,s.upload,s.x,s.y,s.rotate,s.placed_by,s.placed_at from plan_board.card_stickers s, plan_board.cards c
  where s.card_id=$2 and c.id=$3 and (s.upload is null or s.upload in (select id from held)) order by s.placed_at,s.id`,[company,from,to]);
}

/**
 * Labels of another board put on Plan cards that came to the board `to` (#1372, #1379): each card takes the label of the
 * same name and colour there, made when there is none, in the order the labels have on the board they came from (#2247).
 * A board reads its labels by created_at,id and a transaction's now() is one time, so each label made here is a
 * microsecond after the board's newest (as a new board's six are): after every label it already had, those an earlier
 * call of the same bulk move made included.
 * @param {Connection} db @param {Asker} by @param {string} to
 * @param {Array<{card:string,label:string}>} labelled each card's label: its id on the board it came from
 */
export async function labelsThere(db,by,to,labelled) {
 // Each label's name, colour and place in the order are read once, held for share, so a label deleted on the board it came
 // from meanwhile is not copied with no place: its card goes without it. The database holds a creation time to the
 // microsecond, and a Date does not.
 const source=await db.query('select id,name,colour from plan_board.labels where id=any($1::uuid[]) order by created_at,id for share',[[...new Set(labelled.map(one=>one.label))]]);
 const order=new Map(source.map((row,at)=>[row.id,at]));
 const carried=new Map(source.map(row=>[row.id,row]));
 /** @type {Map<string,string>} */
 const there=new Map();
 for(const {card,label} of labelled.filter(one=>carried.has(one.label)).sort((one,other)=>order.get(one.label)-order.get(other.label))) {
  const {name,colour}=carried.get(label);
  const key=`${colour}\n${name}`;
  if(!there.has(key)) {
   const [found]=await db.query('select id from plan_board.labels where board_id=$1 and colour=$2 and name=$3 order by created_at,id limit 1',[to,colour,name]);
   if(found) there.set(key,found.id);
   else {
    const [row]=await db.query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by,created_at) values ($1,$2,$3,$4,$5,
     greatest(now(),(select max(created_at)+interval '1 microsecond' from plan_board.labels where board_id=$2))) returning id`,[by.company,to,name,colour,by.person]);
    await recordActivity(db,by,{board:to,kind:'label.created',after:{label:row.id,name,colour}});
    there.set(key,row.id);
   }
  }
  await db.query('insert into plan_board.card_labels(company_id,board_id,card_id,label_id) values ($1,$2,$3,$4) on conflict do nothing',[by.company,to,card,there.get(key)]);
 }
}
/**
 * A board's labels copied to another board (#1683): each of the source's with its name and colour, made when its own was
 * so the copy keeps their order, and recorded as `label.created` on the copy, as a label a list's move makes there is
 * (labelsThere). Returns each source label's copy. @param {Connection} db @param {Asker} by @param {string} from @param {string} to
 * @returns {Promise<Map<string,string>>}
 */
export async function copyLabels(db,by,from,to) {
 /** @type {Map<string,string>} */
 const copied=new Map();
 let made=0;
 for(const {id} of await db.query('select id from plan_board.labels where board_id=$1 order by created_at,id',[from])) {
  // Each a microsecond after the one before it, so the copy keeps their order where the source's share a created_at: a
  // board reads its labels by created_at,id, and the copy's ids are new.
  const [label]=await db.query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by,created_at)
   select company_id,$2,name,colour,$3,created_at+($4::int*interval '1 microsecond') from plan_board.labels where id=$1 returning id,name,colour`,[id,to,by.person,made++]);
  await recordActivity(db,by,{board:to,kind:'label.created',after:{label:label.id,name:label.name,colour:label.colour}});
  copied.set(id,label.id);
 }
 return copied;
}
/**
 * Refused when a list or a Plan card would cross between a board an Administrator asked to delete and one that stays
 * (#1367): the erasure takes neither one made after the request nor one from before it carried out of its reach.
 * @param {Connection} db @param {string} from @param {string} to
 */
export async function notErasing(db,from,to) {
 const erasing=await db.query(`select b.id from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
  and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=any($1::uuid[])`,[[from,to]]);
 if(erasing.length===1) throw new Refused(409,'erasing');
}
/**
 * A card's checklists copied onto another card, in their order, each item as it is: its name, whether it is ticked, its
 * member and its due date (#1374, a list's copy). The other card may be on another board (#1379, a card's copy): there an
 * item keeps its member only when they read that board. @param {Connection} db @param {Asker} by @param {string} from @param {string} to
 */
export async function copyChecklists(db,by,from,to) {
 for(const checklist of await db.query('select id from plan_board.checklists where card_id=$1 order by position,created_at,id',[from])) {
  const [made]=await db.query(`insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by)
   select k.company_id,c.board_id,c.id,k.name,k.position,$3 from plan_board.checklists k join plan_board.cards c on c.id=$2
   where k.id=$1 returning id,board_id as board`,[checklist.id,to,by.person]);
  await db.query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,checked,person_id,due_at,created_by)
   select i.company_id,$2,$3,i.name,i.position,i.checked,
    case when exists(select 1 from plan_board.people p where p.company_id=i.company_id and p.person_id=i.person_id and ${readsBoard}) or ${agentOn('$2::uuid','i.person_id','i.company_id')} then i.person_id end,
    i.due_at,$4 from plan_board.checklist_items i where i.checklist_id=$1`,[checklist.id,made.board,made.id,by.person]);
 }
}
/**
 * A card's members put on its copy (#4187): those the card shows (#1698, #2074, memberReads) who read the board the copy
 * is on, an Agent that is its member among them (#3421): one who no longer reads the card's own board keeps their place on
 * it, not on the copy. @param {Connection} db @param {Asker} by @param {string} from @param {string} to @param {string} board the copy's
 */
export async function copyMembers(db,by,from,to,board) {
 await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by,added_at)
  select $1,$2,$3,m.person_id,$4,m.added_at from plan_board.card_members m join plan_board.cards s on s.id=m.card_id
  where m.card_id=$5 and ${memberReads('s')} and (${agentOn('$2::uuid','m.person_id','$1::uuid')}
   or exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=m.person_id and ${readsBoard}))`,[by.company,board,to,by.person,from]);
}
/**
 * A card copied with its list or its board (#1380, #1683, #4187), at its own position in the list `list` of the board
 * `board`: its dates, its description and the images in it, its cover, its location, its members who read that board, its
 * labels (`labels` maps them to the board's own, none on the card's own board), its attachments, stickers, checklists
 * and Content section (#5840), each file a stored copy of its own; a template stays one, and a mirror shows the same card. Its Custom Fields' values are
 * the caller's, which knows the fields they go to. A part is copied only when the card has it. Returns the copy's id.
 * @param {Connection} db @param {Asker} by @param {string} from @param {{board:string,list:string,labels?:Map<string,string>}} to
 */
export async function cardCopied(db,by,from,{board,list,labels}) {
 const [has]=await db.query(`select c.cover_attachment as cover,position('](files/' in c.description)>0 as files,
  exists(select 1 from plan_board.attachments x where x.card_id=c.id) as attachments,exists(select 1 from plan_board.card_stickers x where x.card_id=c.id) as stickers,
  exists(select 1 from plan_board.checklists x where x.card_id=c.id) as checklists,exists(select 1 from plan_board.content_channels x where x.card_id=c.id) as content from plan_board.cards c where c.id=$1`,[from]);
 const [made]=await db.query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,${dateColumns},description,template,mirror_of,cover_colour,cover_photo,cover_size,${locationColumns},created_by)
  select company_id,$2,$3,name,position,${dateColumns},description,template,mirror_of,cover_colour,cover_photo,cover_size,${locationColumns},$4 from plan_board.cards where id=$1 returning id`,[from,board,list,by.person]);
 await copyMembers(db,by,from,made.id,board);
 if(labels) await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
  select $1,$2,$3,t.made from plan_board.card_labels x join unnest($5::uuid[],$6::uuid[]) as t(was,made) on t.was=x.label_id where x.card_id=$4`,[by.company,board,made.id,from,[...labels.keys()],[...labels.values()]]);
 else await db.query('insert into plan_board.card_labels(company_id,board_id,card_id,label_id) select company_id,board_id,$2,label_id from plan_board.card_labels where card_id=$1',[from,made.id]);
 if(has.files) await copyFiles(db,from,made.id,by.person);
 // Its attachments (#1375), each file copied in the storage as the copy's own (#1719), and its cover made from the copy's
 // attachment when it is one; a cover's colour, size or library photo (#1775) came with the row.
 const attachments=has.attachments?await copyAttachments(db,by.company,from,made.id,by.person):new Map();
 if(has.cover&&attachments.has(has.cover)) await db.query('update plan_board.cards set cover_attachment=$2 where id=$1',[made.id,attachments.get(has.cover)]);
 if(has.content) await copyChannels(db,from,made.id,board,attachments);
 if(has.stickers) await copyStickers(db,by.company,from,made.id);
 if(has.checklists) await copyChecklists(db,by,from,made.id);
 return made.id;
}
/**
 * A new board copied from `source` (#1381, #1383), by its name and visibility, with the columns named copied: its maker
 * its first Admin and only member, an activity entry with `after`, and each open list in order with what is set on it,
 * each an activity entry naming the list it came from. `made` copies what else the board brings before its lists,
 * and `eachList` what each list brings with it to the new board.
 * @param {Connection} db @param {Asker} by @param {string} source
 * @param {{name:string,visibility:string,columns:string[],after:object,made?:(board:string)=>Promise<void>,eachList?:(from:string,to:{id:string},board:string)=>Promise<void>}} made
 * @returns {Promise<{id:string,name:string,made_at:Date,visibility:string,template?:boolean}>}
 */
export async function boardCopied(db,by,source,{name,visibility,columns,after,made,eachList}) {
 const copied=columns.join(',');
 const [row]=await db.query(`insert into plan_board.boards(company_id,name,made_by,visibility,${copied})
  select company_id,$2,$3,$4,${copied} from plan_board.boards where id=$1 returning id,name,made_at,visibility,template`,[source,name,by.person,visibility]);
 // A board an Administrator asked to delete is not carried out of the erasure's reach into one made after it (#1367).
 await notErasing(db,source,row.id);
 await db.query("insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,'admin',$3)",[by.company,row.id,by.person]);
 await recordActivity(db,by,{board:row.id,kind:'board.created',after});
 if(made) await made(row.id);
 for(const list of await db.query('select id from plan_board.lists where board_id=$1 and archived_at is null order by pinned desc,position,created_at,id',[source])) {
  const [copy]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,colour,collapsed,pinned,card_limit,created_by)
   select company_id,$2,name,position,colour,collapsed,pinned,card_limit,$3 from plan_board.lists where id=$1 returning ${listColumns}`,[list.id,row.id,by.person]);
  await recordActivity(db,by,{board:row.id,list:copy.id,kind:'list.created',after:{name:copy.name,position:copy.position,copiedFrom:list.id}});
  if(eachList) await eachList(list.id,copy,row.id);
 }
 return row;
}
