import { Refused } from '../refused.mjs';
import { readsBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';

// A Plan card's parts as they are copied, moved or mirrored with it (#1375, #1379, #1380, #1701): its files, its labels
// on the board it goes to, its checklists, and the storage files the install deletes once nothing names them.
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
 * A copied card's files (#1373): each of its source's copied as its own, and its description naming the copies, so it
 * keeps its images whatever becomes of its source. @param {Connection} db @param {string} from @param {string} to @param {string} person
 */
export async function copyFiles(db,from,to,person) {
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

/**
 * Labels of another board put on Plan cards that came to the board `to` (#1372, #1379): each card takes the label of the
 * same name and colour there, made when there is none, in the order the labels were made.
 * @param {Connection} db @param {Asker} by @param {string} to
 * @param {Array<{card:string,name:string,colour:string,created_at:Date}>} labelled
 */
export async function labelsThere(db,by,to,labelled) {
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
    case when exists(select 1 from plan_board.people p where p.company_id=i.company_id and p.person_id=i.person_id and ${readsBoard}) then i.person_id end,
    i.due_at,$4 from plan_board.checklist_items i where i.checklist_id=$1`,[checklist.id,made.board,made.id,by.person]);
 }
}
