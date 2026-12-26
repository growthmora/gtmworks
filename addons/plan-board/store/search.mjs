import { uuid, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { folded, foldedSql, likeText, sought, nameOrder } from '../public/folded.mjs';
import { readings } from '../public/meant.mjs';
import { searchOf } from '../search-query.mjs';
import { askerReads, memberReads, notFound, readsBoardOf } from './access.mjs';
import { iso } from './rows.mjs';

// The Plan board's search (#1390, spec #1365 story 76): the Plan cards and the boards a person finds across every board
// they read now, as store/access.mjs says, a Guest's only the boards they are on. What was typed is read by
// ../search-query.mjs; each term is a condition here, its value always a parameter, and every text compared folded
// (../public/folded.mjs), so Arabic is found however its marks were written. Cards are open ones on open boards unless
// `is:archived` asks for the archived; a mirror is not found itself, the card it shows is. Boards are found by their name
// when the search is words alone (with `board:` and `is:starred`), open.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {import('../search-query.mjs').Term} Term */

/** The most cards a search answers with (the page shows more as asked), and the most boards. */
const mostCards=200, mostBoards=200;
/** A word, or a phrase in quotes, as an SQL `like` pattern that finds it anywhere (public/folded.mjs). @param {string} word */
const anywhere=word=>`%${likeText(sought(word))}%`;
/** When a card `c` was last changed: made, or changed in its board's activity. */
const touched='greatest(c.created_at,(select max(a.at) from plan_board.activity a where a.card_id=c.id))';
/** The stretch of `due:`, `created:` and `edited:`: a day, a week, a month or a number of days (digits alone, searchOf). @param {string} value */
const stretch=value=>value==='day'?"interval '1 day'":value==='week'?"interval '7 days'":value==='month'?"interval '1 month'":value==='year'?"interval '1 year'":`make_interval(days=>${Number(value)})`;
/** Where a word is found in a card `c` of its list `l` and board `b`, by the part the operator names; `at` is its parameter. */
const inPart=/** @type {Record<string,(at:string)=>string>} */({
 name:at=>`${foldedSql('c.name')} like ${at}`,
 description:at=>`${foldedSql('c.description')} like ${at}`,
 checklist:at=>`exists(select 1 from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id where k.card_id=c.id and ${foldedSql('i.name')} like ${at})`,
 comment:at=>`exists(select 1 from plan_board.comments k where k.card_id=c.id and ${foldedSql('k.body')} like ${at})`,
 board:at=>`${foldedSql('b.name')} like ${at}`,
 list:at=>`${foldedSql('l.name')} like ${at}`,
});
/** The operators whose value is a word a person types, not a choice of ours. */
const inWords=new Set(['text','member','label',...Object.keys(inPart)]);
/** What `has:` asks of a card `c`. */
const hasSql=/** @type {Record<string,string>} */({
 attachments:'exists(select 1 from plan_board.attachments x where x.card_id=c.id)',
 description:"coalesce(c.description,'')<>''",
 cover:'(c.cover_attachment is not null or c.cover_colour is not null or c.cover_photo is not null)',
 // A card's members are those who read its board now (#1698), as the card shows them.
 members:`exists(select 1 from plan_board.card_members m where m.card_id=c.id and ${memberReads('c')})`,
 stickers:'exists(select 1 from plan_board.card_stickers s where s.card_id=c.id)',
 checklists:'exists(select 1 from plan_board.checklists k where k.card_id=c.id)',
 comments:'exists(select 1 from plan_board.comments k where k.card_id=c.id)',
});
/** Whether a term finds boards too: a word, `board:`, `is:open` and `is:starred`, none of them negated. @param {Term} term */
const findsBoards=term=>!term.not&&(term.op==='text'||term.op==='board'||(term.op==='is'&&['open','starred'].includes(term.value)));

/**
 * @typedef {{updated:string|null,board:string|null,closed:boolean,starred:boolean,descriptions:boolean,sort:'created'|'edited'|'due'|null}} PageFilters
 * the search page's own filters, as the reading records them: cards last updated within a day, a week, a month or a year;
 * one board; closed boards and archived cards shown too; starred boards only; card descriptions searched (on unless
 * turned off); and the cards' sort. Sorting and filtering by update or board show card results alone.
 */
/** The search page's filters as asked, each checked. @param {Record<string,unknown>} asked @returns {PageFilters} */
export function pageFiltersOf(asked) {
 const updated=asked.updated||null, board=asked.board||null, sort=asked.sort||null;
 if(updated!==null&&!['day','week','month','year'].includes(/** @type {string} */(updated))) throw new Refused(400,'filterInvalid');
 if(board!==null&&(typeof board!=='string'||!uuid.test(board))) throw new Refused(400,'filterInvalid');
 if(sort!==null&&!['created','edited','due'].includes(/** @type {string} */(sort))) throw new Refused(400,'filterInvalid');
 const flag=(/** @type {string} */ name,on=false)=>{ const one=asked[name]; if(one==null||one==='') return on; if(one!=='1'&&one!=='0') throw new Refused(400,'filterInvalid'); return one==='1'; };
 return {updated:/** @type {string|null} */(updated),board:board?/** @type {string} */(board).toLowerCase():null,closed:flag('closed'),starred:flag('starred'),descriptions:flag('descriptions',true),sort:/** @type {PageFilters['sort']} */(sort)};
}

/** @param {StoreFrame} frame */
export const searchStore=({inCompany})=>({
  /**
   * The Plan cards and boards a search finds, of those the person reads (searchOf reads what was typed), narrowed by the
   * search page's filters (pageFiltersOf), at most `limit` cards and `mostBoards` boards: each card with its board, its
   * list, its labels, its dates and whether it is archived; each board with whether the person starred it, whether it
   * is closed and when it was last updated. With how many cards and boards there are in all (`cardsFound`,
   * `boardsFound`), whatever is given of them; the search as read, so the page says what it did not understand;
   * and `most`, the most cards it ever gives, so the page stops offering more there (#1878).
   * `names`: a word is looked for in a card's name alone, and the archived cards are found after the others (#5304), for the
   * app's search box, which shows a few cards by their names.
   * @param {Asker} by @param {unknown} typed @param {{limit?:number,filters?:Record<string,unknown>,names?:boolean}} [options]
   */
  search:(by,typed,{limit,filters={},names=false}={})=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor) throw notFound();
   const search=searchOf(typed);
   const page=pageFiltersOf(filters);
   if(!search.terms.length) return {search,cards:[],boards:[],cardsFound:0,boardsFound:0,most:mostCards};
   const answer=async(/** @type {Term[]} */ terms)=>{
   /** @type {unknown[]} */
   const values=[by.company,by.person];
   const value=(/** @type {unknown} */ one)=>`$${values.push(one)}`;
   const starred='exists(select 1 from plan_board.board_stars s where s.board_id=b.id and s.person_id=$2)';
   /** One term as a condition on a card `c` of its list `l` and board `b`. @param {Term} term */
   const cardSql=term=>{
    switch(term.op) {
     case 'text': { const at=value(anywhere(term.value)); return `(${(names?['name']:['name',...page.descriptions?['description']:[],'checklist','comment']).map(part=>inPart[part](at)).join(' or ')})`; }
     // `me` is the searcher, who reads the card's board; another member only while they read it (#1698).
     case 'member': return term.value.toLowerCase()==='me'?'exists(select 1 from plan_board.card_members m where m.card_id=c.id and m.person_id=$2)'
      :`exists(select 1 from plan_board.card_members m join plan_board.people n on n.person_id=m.person_id and n.company_id=$1 where m.card_id=c.id and ${memberReads('c')} and ${foldedSql('n.name')} like ${value(anywhere(term.value))})`;
     case 'label': { const at=value(term.value);
      return `exists(select 1 from plan_board.card_labels x join plan_board.labels g on g.id=x.label_id where x.card_id=c.id and (${foldedSql('g.name')}=${value(folded(term.value))} or g.colour=${at} or split_part(g.colour,'_',1)=${at}))`; }
     case 'board': return uuid.test(term.value)?`b.id=${value(term.value.toLowerCase())}`:inPart.board(value(anywhere(term.value)));
     case 'has': return hasSql[term.value];
     case 'due': return term.value==='overdue'?'(c.due_at<now() and not c.complete)':term.value==='complete'?'(c.due_at is not null and c.complete)'
      :term.value==='incomplete'?'(c.due_at is not null and not c.complete)':`(c.due_at>=now() and c.due_at<now()+${stretch(term.value)})`;
     case 'created': return `c.created_at>=now()-${stretch(term.value)}`;
     case 'edited': return `${touched}>=now()-${stretch(term.value)}`;
     case 'is': return /** @type {Record<string,string>} */({archived:'(c.archived_at is not null or l.archived_at is not null)',starred,complete:'c.complete',incomplete:'not c.complete'})[term.value]??'(c.archived_at is null and l.archived_at is null)';
     default: return inPart[term.op](value(anywhere(term.value)));
    }
   };
   // Open cards on open boards, unless the search asks for archived ones (`is:archived`, or `-is:open`), or the page
   // shows closed boards and archived cards too.
   const archived=terms.some(term=>term.op==='is'&&['open','archived'].includes(term.value)&&(term.value==='archived')!==term.not);
   const conditions=[...terms.map(term=>`${term.not?'not ':''}coalesce(${cardSql(term)},false)`),
    ...page.updated?[`${touched}>=now()-${stretch(page.updated)}`]:[],...page.board?[`b.id=${value(page.board)}`]:[],...page.starred?[starred]:[],
    ...page.closed||archived||names?[]:['c.archived_at is null and l.archived_at is null'],...page.closed?[]:['b.closed_at is null']];
   const order={created:'c.created_at desc',edited:`${touched} desc`,due:'c.due_at nulls last'}[page.sort??search.sort];
   const cards=await db.query(`select c.id,c.name,c.start_at as start,c.due_at as due,c.complete,(c.archived_at is not null or l.archived_at is not null) as archived,
    json_build_object('id',b.id,'name',b.name,'closed',b.closed_at is not null) as board,json_build_object('id',l.id,'name',l.name) as list,
    coalesce((select json_agg(json_build_object('name',g.name,'colour',g.colour) order by g.created_at,g.id) from plan_board.card_labels x
     join plan_board.labels g on g.id=x.label_id where x.card_id=c.id),'[]') as labels,count(*) over()::int as found
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
    where c.company_id=$1 and c.mirror_of is null and ${askerReads('c.board_id')} and ${conditions.join(' and ')}
    order by ${names?'(c.archived_at is not null or l.archived_at is not null),':''}${order},c.id limit ${value(Math.min(limit??mostCards,mostCards))}`,values);
   // Boards, by their name, when every term finds boards and one of them is a word or `board:`, and the page neither
   // sorts nor filters by update or board (the reading: sorting and filtering show card results alone).
   const named=terms.filter(term=>term.op==='text'||term.op==='board');
   /** @type {Array<{id:string,name:string,starred:boolean,closed:boolean,updated:string|null}>} */
   let boards=[], boardsFound=0;
   if(named.length&&terms.every(findsBoards)&&!page.updated&&!page.board&&!page.sort) {
    /** @type {unknown[]} */
    const asked=[by.company,by.person];
    const at=(/** @type {unknown} */ one)=>`$${asked.push(one)}`;
    // The board is `o`: readsBoardOf reads the boards as `b` itself.
    const starredBoard='exists(select 1 from plan_board.board_stars s where s.board_id=o.id and s.person_id=$2)';
    const where=named.map(term=>term.op==='board'&&uuid.test(term.value)?`o.id=${at(term.value.toLowerCase())}`:`${foldedSql('o.name')} like ${at(anywhere(term.value))}`);
    if(page.starred||terms.some(term=>term.op==='is'&&term.value==='starred')) where.push(starredBoard);
    if(!page.closed) where.push('o.closed_at is null');
    const rows=await db.query(`select o.id,o.name,${starredBoard} as starred,o.closed_at is not null as closed,
     greatest(o.made_at,(select max(a.at) from plan_board.activity a where a.board_id=o.id)) as updated,count(*) over()::int as found from plan_board.boards o
     where o.company_id=$1 and ${askerReads('o.id')} and ${where.join(' and ')}
     order by ${nameOrder('o.name')},o.id limit ${at(mostBoards)}`,asked);
    boardsFound=rows[0]?.found??0;
    boards=rows.map(({found:_,...board})=>({...board,updated:iso(board.updated)}));
   }
   return {cards:cards.map(({found:_,...card})=>({...card,start:iso(card.start),due:iso(card.due)})),boards,cardsFound:cards[0]?.found??0,boardsFound,most:mostCards};
   };
   const nothing=(/** @type {{cardsFound:number,boardsFound:number}} */ found)=>!found.cardsFound&&!found.boardsFound;
   let found=await answer(search.terms);
   // Words that find nothing are read on the other keyboard (#5334), each term's own.
   for(let at=0;at<3&&nothing(found);at++) {
    const terms=search.terms.map(term=>inWords.has(term.op)?{...term,value:readings(term.value)[at]??term.value}:term);
    if(terms.some((term,index)=>term.value!==search.terms[index].value)) found=await answer(terms);
   }
   return {search,...found};
  },{snapshot:true}),
});
