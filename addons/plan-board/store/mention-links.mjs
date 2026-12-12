import { linksIn, neutralLinks } from '../comments.mjs';
import { uuid, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { readsBoardOf } from './access.mjs';

// A Plan card or a board mentioned in a comment or a description (#2455). It is kept in the text as a person's mention
// is, by its id, `[@card](card:<id>)` or `[@board](board:<id>)`, never with its title: the writer may mention only a card
// or a board they read, and each reader is told the name of one they read, open, alone (`mentioned`), so a mention of a
// card or board the reader may not read, or one archived, closed or deleted since, is drawn without its title. It starts
// no Run and notifies no one.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The most cards, and the most boards, one read names. */
const mostNamed=100;
/** Whether the person `p` ($1 Company, $2 person) reads the board the SQL `board` names. @param {string} board */
const reads=board=>`exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)})`;

/**
 * A text as it is kept, its card and board mentions without their titles (neutralLinks); each card or board it newly
 * mentions (one `before` did not) one the writer reads in their Company, refused with 400 mentionLinkInvalid otherwise.
 * An Agent's own text (`by` with no person) is kept as written, its mentions named to each reader as theirs.
 * @param {Connection} db @param {Asker|null} by @param {string} text @param {string} [before] the text it replaces
 */
export async function linksChecked(db,by,text,before='') {
 const kept=neutralLinks(text);
 if(!by?.person||by.role===visitor) return kept;
 const was=linksIn(before??'');
 const {cards,boards}=linksIn(kept);
 const newCards=cards.filter(id=>!was.cards.includes(id)), newBoards=boards.filter(id=>!was.boards.includes(id));
 const found=newCards.length?await db.query(`select c.id from plan_board.cards c where c.company_id=$1 and c.id=any($3::uuid[]) and ${reads('c.board_id')}`,[by.company,by.person,newCards]):[];
 const foundBoards=newBoards.length?await db.query(`select o.id from plan_board.boards o where o.company_id=$1 and o.id=any($3::uuid[]) and o.drawer_of is null and ${reads('o.id')}`,[by.company,by.person,newBoards]):[];
 if(found.length!==newCards.length||foundBoards.length!==newBoards.length) throw new Refused(400,'mentionLinkInvalid');
 return kept;
}

/** The ids asked for, each an id, at most `mostNamed`. @param {unknown} value */
function idsOf(value) {
 const ids=typeof value==='string'&&value?value.split(','):[];
 if(ids.length>mostNamed||ids.some(id=>!uuid.test(id))) throw new Refused(400,'mentionLinkInvalid');
 return [...new Set(ids.map(id=>id.toLowerCase()))];
}

/** @param {StoreFrame} frame */
export const mentionLinksStore=({inCompany})=>({
 /**
  * The Plan cards and boards of those asked for that the person reads now, with their names (#2455): an open card of an
  * open list on an open board, with its board's name; an open board that is no Drawer. One they may not read, archived,
  * closed or gone is left out, so the page draws its mention without a title. A visitor names none.
  * @param {Asker} by @param {{cards?:unknown,boards?:unknown}} asked
  */
 mentioned:(by,asked)=>inCompany(by,async db=>{
  const cards=idsOf(asked.cards), boards=idsOf(asked.boards);
  if(!by.person||by.role===visitor) return {cards:[],boards:[]};
  const namedCards=cards.length?await db.query(`select c.id,c.name,json_build_object('id',o.id,'name',o.name) as board
   from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards o on o.id=c.board_id
   where c.company_id=$1 and c.id=any($3::uuid[]) and c.archived_at is null and l.archived_at is null and o.closed_at is null and ${reads('c.board_id')}
   order by c.id`,[by.company,by.person,cards]):[];
  const namedBoards=boards.length?await db.query(`select o.id,o.name from plan_board.boards o
   where o.company_id=$1 and o.id=any($3::uuid[]) and o.closed_at is null and o.drawer_of is null and ${reads('o.id')} order by o.id`,[by.company,by.person,boards]):[];
  return {cards:namedCards,boards:namedBoards};
 },{snapshot:true}),
});
