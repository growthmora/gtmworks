import { visitor } from '../contract.mjs';
import { folded, foldedSql } from '../public/folded.mjs';
import { searchOf } from '../search-query.mjs';
import { notFound, readsBoardOf } from './access.mjs';
import { iso } from './rows.mjs';

// The Plan board's search (#1390, spec #1365 story 76): the Plan cards and the boards a person finds across every board
// they read now, as store/access.mjs says, a Guest's only the boards they are on. What was typed is read by
// ../search-query.mjs; each term is a condition here, its value always a parameter, and every text compared folded
// (../public/folded.mjs), so Arabic is found however its marks were written. Cards are open ones on open boards unless
// `is:archived` asks for the archived; a mirror is not found itself, the card it shows is. Boards are found by their name
// when the search is words alone (with `board:` and `is:starred`), open and not a Drawer.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {import('../search-query.mjs').Term} Term */

/** The most cards and boards a search answers with. */
const mostCards=50, mostBoards=20;
/** Whether the person reads the board the SQL `board` names, as plan_board.people $1 (Company) and $2 (person). @param {string} board */
const reads=board=>`exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)})`;
/** A folded word as an SQL `like` pattern that finds it anywhere: its %, _ and \ only themselves. @param {string} word */
const anywhere=word=>`%${folded(word).replace(/[%_\\]/g,mark=>`\\${mark}`)}%`;
/** When a card `c` was last changed: made, or changed in its board's activity. */
const touched='greatest(c.created_at,(select max(a.at) from plan_board.activity a where a.card_id=c.id))';
/** The stretch of `due:`, `created:` and `edited:`: a day, a week, a month or a number of days (digits alone, searchOf). @param {string} value */
const stretch=value=>value==='day'?"interval '1 day'":value==='week'?"interval '7 days'":value==='month'?"interval '1 month'":`make_interval(days=>${Number(value)})`;
/** Where a word is found in a card `c` of its list `l` and board `b`, by the part the operator names; `at` is its parameter. */
const inPart=/** @type {Record<string,(at:string)=>string>} */({
 name:at=>`${foldedSql('c.name')} like ${at}`,
 description:at=>`${foldedSql('c.description')} like ${at}`,
 checklist:at=>`exists(select 1 from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id where k.card_id=c.id and ${foldedSql('i.name')} like ${at})`,
 comment:at=>`exists(select 1 from plan_board.comments k where k.card_id=c.id and ${foldedSql('k.body')} like ${at})`,
 board:at=>`${foldedSql('b.name')} like ${at}`,
 list:at=>`${foldedSql('l.name')} like ${at}`,
});
/** What `has:` asks of a card `c`. */
const hasSql=/** @type {Record<string,string>} */({
 attachments:'exists(select 1 from plan_board.attachments x where x.card_id=c.id)',
 description:"coalesce(c.description,'')<>''",
 cover:'(c.cover_attachment is not null or c.cover_colour is not null)',
 members:'exists(select 1 from plan_board.card_members m where m.card_id=c.id)',
 stickers:'exists(select 1 from plan_board.card_stickers s where s.card_id=c.id)',
 checklists:'exists(select 1 from plan_board.checklists k where k.card_id=c.id)',
 comments:'exists(select 1 from plan_board.comments k where k.card_id=c.id)',
});
/** Whether a term finds boards too: a word, `board:`, `is:open` and `is:starred`, none of them negated. @param {Term} term */
const findsBoards=term=>!term.not&&(term.op==='text'||term.op==='board'||(term.op==='is'&&term.value!=='archived'));

/** @param {StoreFrame} frame */
export const searchStore=({inCompany})=>({
  /**
   * The Plan cards and boards a search finds, of those the person reads (searchOf reads what was typed), at most `limit`
   * of each: each card with its board, its list, its labels, its dates and whether it is archived; each board with
   * whether the person starred it. With the search as read, so the page says what it did not understand.
   * @param {Asker} by @param {unknown} typed @param {{limit?:number}} [options]
   */
  search:(by,typed,{limit}={})=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor) throw notFound();
   const search=searchOf(typed);
   if(!search.terms.length) return {search,cards:[],boards:[]};
   /** @type {unknown[]} */
   const values=[by.company,by.person];
   const value=(/** @type {unknown} */ one)=>`$${values.push(one)}`;
   const starred='exists(select 1 from plan_board.board_stars s where s.board_id=b.id and s.person_id=$2)';
   /** One term as a condition on a card `c` of its list `l` and board `b`. @param {Term} term */
   const cardSql=term=>{
    switch(term.op) {
     case 'text': { const at=value(anywhere(term.value)); return `(${['name','description','checklist','comment'].map(part=>inPart[part](at)).join(' or ')})`; }
     case 'member': return term.value.toLowerCase()==='me'?'exists(select 1 from plan_board.card_members m where m.card_id=c.id and m.person_id=$2)'
      :`exists(select 1 from plan_board.card_members m join plan_board.people n on n.person_id=m.person_id and n.company_id=$1 where m.card_id=c.id and ${foldedSql('n.name')} like ${value(anywhere(term.value))})`;
     case 'label': { const at=value(term.value);
      return `exists(select 1 from plan_board.card_labels x join plan_board.labels g on g.id=x.label_id where x.card_id=c.id and (${foldedSql('g.name')}=${value(folded(term.value))} or g.colour=${at} or split_part(g.colour,'_',1)=${at}))`; }
     case 'has': return hasSql[term.value];
     case 'due': return term.value==='overdue'?'(c.due_at<now() and not c.complete)':term.value==='complete'?'(c.due_at is not null and c.complete)'
      :term.value==='incomplete'?'(c.due_at is not null and not c.complete)':`(c.due_at>=now() and c.due_at<now()+${stretch(term.value)})`;
     case 'created': return `c.created_at>=now()-${stretch(term.value)}`;
     case 'edited': return `${touched}>=now()-${stretch(term.value)}`;
     case 'is': return term.value==='archived'?'(c.archived_at is not null or l.archived_at is not null)':term.value==='starred'?starred:'(c.archived_at is null and l.archived_at is null)';
     default: return inPart[term.op](value(anywhere(term.value)));
    }
   };
   // Open cards, unless the search asks for archived ones (`is:archived`, or `-is:open`).
   const archived=search.terms.some(term=>term.op==='is'&&term.value!=='starred'&&(term.value==='archived')!==term.not);
   const conditions=search.terms.map(term=>`${term.not?'not ':''}coalesce(${cardSql(term)},false)`);
   const order={created:'c.created_at desc',edited:`${touched} desc`,due:'c.due_at nulls last'}[search.sort];
   const cards=await db.query(`select c.id,c.name,c.start_at as start,c.due_at as due,c.complete,(c.archived_at is not null or l.archived_at is not null) as archived,
    json_build_object('id',b.id,'name',b.name,'drawer',b.drawer_of is not null) as board,json_build_object('id',l.id,'name',l.name) as list,
    coalesce((select json_agg(json_build_object('name',g.name,'colour',g.colour) order by g.created_at,g.id) from plan_board.card_labels x
     join plan_board.labels g on g.id=x.label_id where x.card_id=c.id),'[]') as labels
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
    where c.company_id=$1 and b.closed_at is null and c.mirror_of is null and ${reads('c.board_id')}
    ${archived?'':'and c.archived_at is null and l.archived_at is null'} and ${conditions.join(' and ')}
    order by ${order},c.id limit ${value(Math.min(limit??mostCards,mostCards))}`,values);
   // Boards, by their name, when every term finds boards and one of them is a word or `board:`.
   const named=search.terms.filter(term=>term.op==='text'||term.op==='board');
   /** @type {Array<{id:string,name:string,starred:boolean}>} */
   let boards=[];
   if(named.length&&search.terms.every(findsBoards)) {
    /** @type {unknown[]} */
    const asked=[by.company,by.person];
    const at=(/** @type {unknown} */ one)=>`$${asked.push(one)}`;
    // The board is `o`: readsBoardOf reads the boards as `b` itself.
    const starredBoard='exists(select 1 from plan_board.board_stars s where s.board_id=o.id and s.person_id=$2)';
    const where=named.map(term=>`${foldedSql('o.name')} like ${at(anywhere(term.value))}`);
    if(search.terms.some(term=>term.op==='is'&&term.value==='starred')) where.push(starredBoard);
    boards=await db.query(`select o.id,o.name,${starredBoard} as starred from plan_board.boards o
     where o.company_id=$1 and o.closed_at is null and o.drawer_of is null and ${reads('o.id')} and ${where.join(' and ')}
     order by o.name,o.id limit ${at(Math.min(limit??mostBoards,mostBoards))}`,asked);
   }
   return {search,cards:cards.map(card=>({...card,start:iso(card.start),due:iso(card.due)})),boards};
  },{snapshot:true}),
});
