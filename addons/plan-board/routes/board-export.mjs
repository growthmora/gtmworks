import { gateHeaders } from '../contract.mjs';
import { boardCsv, boardJson, fileNameOf } from '../export.mjs';
import { wordsOf } from '../pages.mjs';
import { id } from './requests.mjs';

// The routes of a board's export (#1382, #1701): the board as JSON and as CSV, for whoever reads it (a Viewer and an
// Observer too), saved as a file. A visitor to a public board is not offered it: its page has no board menu, and the
// gate passes a visitor none of these paths (contract.mjs visitorPath). Printing and the QR code of its link are the page's own (public/page/board-export.js).
/** @typedef {import('./requests.mjs').Route} Route */
/** The most activity entries a JSON export holds, newest first. */
const exportedActivity=1000;
/** How a file is answered: saved, by a name made of the board's. @param {string} name @param {string} type */
export const saved=(name,type)=>({'Content-Type':type,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(name)}`});

/**
 * A board as an export holds it: its read, with each archived list's Plan cards, which the read leaves out.
 * @param {any} store @param {any} by @param {string} board
 */
export async function exportedRead(store,by,board) {
 const read=await store.contents(by,board);
 const cards=await store.archivedListCards(by,board);
 return {...read,archivedLists:read.archivedLists.map((/** @type {any} */ list)=>({...list,cards:cards.filter((/** @type {any} */ card)=>card.list===list.id)}))};
}

/**
 * A board's activity as its JSON export holds it: a page at a time, as its Activity panel reads it, up to the most an
 * export holds, newest first. @param {any} store @param {any} by @param {string} board
 */
export async function exportedActivityOf(store,by,board) {
 /** @type {any[]} */
 const activity=[];
 for(let before;activity.length<exportedActivity;) {
  const page=await store.activity(by,board,{before,limit:200});
  activity.push(...page);
  if(page.length<200) break;
  before=page.at(-1).id;
 }
 return activity.slice(0,exportedActivity);
}

/** @type {Route[]} */
export const boardExportRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/export\\.json$`,'i'),async(store,by,[board])=>{
  const read=await exportedRead(store,by,board);
  const activity=await exportedActivityOf(store,by,board);
  return [200,boardJson(read,activity,new Date()),saved(`${fileNameOf(read.name)}.json`,'application/json; charset=utf-8')];
 }],
 ['GET',new RegExp(`^/api/boards/${id}/export\\.csv$`,'i'),async(store,by,[board],request)=>{
  const read=await exportedRead(store,by,board);
  const language=request.headers[gateHeaders.language]==='ar'?'ar':'en';
  // A card's link is its own address in gtmworks's frame (/c/<slug>/plan/c/<card>), at the install's address.
  const prefix=String(request.headers[gateHeaders.prefix]??'').replace(/\/addon$/,'');
  const origin=String(request.headers[gateHeaders.origin]??'');
  const csv=boardCsv(read,{words:wordsOf(language),link:card=>`${origin}${prefix}/c/${card}`,comments:await store.commentCounts(by,board)});
  return [200,Buffer.from(csv,'utf8'),saved(`${fileNameOf(read.name)}.csv`,'text/csv; charset=utf-8')];
 }],
];
