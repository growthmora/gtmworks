import { shown } from './timeline.mjs';

// The Dashboard view's tiles (#1388, spec #1365 story 72): what a tile counts and how it draws it, the four a board
// starts with, and the counts themselves, from the board as its page reads it. The store keeps a board's tiles by these
// words (store/dashboard.mjs) and the page draws them (page/dashboard.js); tests/plan-board-views.test.mjs proves them.

/** What a tile counts the board's cards by: their list, their due date's state, their members, their labels. */
export const tileData=Object.freeze(/** @type {const} */(['list','due','member','label']));
/** How a tile draws its counts. */
export const tileCharts=Object.freeze(/** @type {const} */(['bar','pie']));
/** The most tiles a board's Dashboard holds. */
export const mostTiles=12;
/** @typedef {{id:string,data:typeof tileData[number],chart:typeof tileCharts[number]}} Tile */
/** The tiles a board's Dashboard starts with, until someone on the board changes them. @type {readonly Tile[]} */
export const defaultTiles=Object.freeze([
 {id:'00000000-0000-4000-8000-000000000001',data:'list',chart:'bar'},
 {id:'00000000-0000-4000-8000-000000000002',data:'due',chart:'pie'},
 {id:'00000000-0000-4000-8000-000000000003',data:'member',chart:'bar'},
 {id:'00000000-0000-4000-8000-000000000004',data:'label',chart:'bar'},
].map(tile=>Object.freeze(/** @type {Tile} */(tile))));
/** A due date's states, in the order a tile shows them. */
export const dueStates=Object.freeze(/** @type {const} */(['complete','soon','later','overdue','none']));

/** A card's due state as its front colours it (front-parts.js): complete, overdue, due within a day, later, or none. @param {{due:string|null,complete:boolean}} card @param {number} now */
export function dueStateOf(card,now) {
 if(card.complete) return 'complete';
 if(!card.due) return 'none';
 const due=Date.parse(card.due);
 return due<now?'overdue':due-now<86400000?'soon':'later';
}

/**
 * How many of the board's open cards (not a separator nor a mirror, timeline.mjs `shown`) each part of a tile's data
 * holds: each list in its order; each due state; each of the board's members, anyone else on a card, then Unassigned
 * (key null); each of the board's labels, then No label (key null). A card on two members or labels counts for each.
 * @param {{lists:Array<{id:string,name:string,cards:any[]}>,members?:string[],labels?:Array<{id:string,name:string,colour:string}>}} board
 * @param {typeof tileData[number]} data @param {number} now
 * @returns {Array<{key:string|null,count:number}>}
 */
export function countsOf(board,data,now) {
 const cards=board.lists.flatMap(list=>list.cards.filter(shown));
 if(data==='list') return board.lists.map(list=>({key:list.id,count:list.cards.filter(shown).length}));
 if(data==='due') return dueStates.map(state=>({key:state,count:cards.filter(card=>dueStateOf(card,now)===state).length}));
 if(data==='member') {
  const people=[...new Set([...(board.members??[]),...cards.flatMap(card=>card.members)])];
  return [...people.map(person=>({key:person,count:cards.filter(card=>card.members.includes(person)).length})),{key:null,count:cards.filter(card=>!card.members.length).length}];
 }
 const labels=board.labels??[];
 return [...labels.map(label=>({key:label.id,count:cards.filter(card=>card.labels.includes(label.id)).length})),
  {key:null,count:cards.filter(card=>!card.labels.some(/** @param {string} id */ id=>labels.some(label=>label.id===id))).length}];
}
