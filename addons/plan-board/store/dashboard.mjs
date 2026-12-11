import { randomUUID } from 'node:crypto';
import { defaultTiles, mostTiles, tileCharts, tileData } from '../public/tiles.mjs';
import { Refused } from '../refused.mjs';
import { boardFor, readBoard } from './access.mjs';

// A board's Dashboard (#1388, spec #1365 story 72): its tiles, in their order, each counting the board's cards by one
// thing (public/tiles.mjs) and drawn as a bar graph, a pie chart or a line graph (#2452). The tiles are the board's, the same for everyone on it: a
// board starts with the four of `defaultTiles`, and once someone changes them they are kept (0023_dashboard.sql). Its
// Members and Admins add, change and remove tiles; everyone who reads the board reads them. The counts are worked out
// by the page from the board it reads, so they follow every change of the board as it happens.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {import('../public/tiles.mjs').Tile} Tile */

/**
 * What a tile write says: what it counts and its chart, both for a new tile; one or both for a change (`partly`). Any
 * other key, or a value that is none of theirs, is refused. @param {unknown} body @param {boolean} [partly]
 * @returns {Partial<Omit<Tile,'id'>>}
 */
export function tileOf(body,partly=false) {
 const asked=/** @type {Record<string,unknown>} */(body);
 if(!asked||typeof asked!=='object'||Array.isArray(asked)) throw new Refused(400,'tileInvalid');
 const keys=Object.keys(asked);
 if(keys.some(key=>key!=='data'&&key!=='chart')||(partly?!keys.length:keys.length!==2)) throw new Refused(400,'tileInvalid');
 if('data' in asked&&!tileData.includes(/** @type {any} */(asked.data))) throw new Refused(400,'tileInvalid');
 if('chart' in asked&&!tileCharts.includes(/** @type {any} */(asked.chart))) throw new Refused(400,'tileInvalid');
 return /** @type {Partial<Omit<Tile,'id'>>} */({...('data' in asked?{data:asked.data}:{}),...('chart' in asked?{chart:asked.chart}:{})});
}

/** A board's tiles as kept, or the four it starts with. @param {Connection} db @param {string} board @returns {Promise<Tile[]>} */
async function tilesOf(db,board) {
 const [row]=await db.query('select tiles from plan_board.dashboards where board_id=$1',[board]);
 return row?row.tiles:defaultTiles.map(tile=>({...tile}));
}
/** A board's tiles kept as they now are. @param {Connection} db @param {Asker} by @param {string} board @param {Tile[]} tiles */
async function keep(db,by,board,tiles) {
 await db.query(`insert into plan_board.dashboards(company_id,board_id,tiles,changed_by) values ($1,$2,$3::jsonb,$4)
  on conflict (board_id) do update set tiles=excluded.tiles,changed_by=excluded.changed_by,changed_at=now()`,[by.company,board,JSON.stringify(tiles),by.person]);
 return {tiles};
}
/** A tile of the board, or the missing page. @param {Tile[]} tiles @param {string} id */
const tileAt=(tiles,id)=>{ const at=tiles.findIndex(tile=>tile.id===id); if(at<0) throw new Refused(404,'notFound'); return at; };

/** @param {StoreFrame} frame */
export const dashboardStore=({inCompany})=>({
  /** A board's tiles, for anyone who reads it. @param {Asker} by @param {string} boardId */
  dashboard:(by,boardId)=>inCompany(by,async db=>({tiles:await tilesOf(db,(await readBoard(db,by,boardId)).id)}),{snapshot:true}),
  /** A tile added at the Dashboard's end by a Member or Admin of the board, up to `mostTiles`. @param {Asker} by @param {string} boardId @param {unknown} body */
  addTile:(by,boardId,body)=>inCompany(by,async db=>{
   const board=(await boardFor(db,by,boardId,'member')).id;
   const tile=/** @type {Omit<Tile,'id'>} */(tileOf(body));
   const tiles=await tilesOf(db,board);
   if(tiles.length>=mostTiles) throw new Refused(400,'tooManyTiles');
   return keep(db,by,board,[...tiles,{id:randomUUID(),data:tile.data,chart:tile.chart}]);
  }),
  /** A tile's data or chart changed. @param {Asker} by @param {string} boardId @param {string} tileId @param {unknown} body */
  changeTile:(by,boardId,tileId,body)=>inCompany(by,async db=>{
   const board=(await boardFor(db,by,boardId,'member')).id;
   const change=tileOf(body,true);
   const tiles=await tilesOf(db,board);
   const at=tileAt(tiles,tileId);
   tiles[at]={...tiles[at],...change};
   return keep(db,by,board,tiles);
  }),
  /** A tile removed. @param {Asker} by @param {string} boardId @param {string} tileId */
  removeTile:(by,boardId,tileId)=>inCompany(by,async db=>{
   const board=(await boardFor(db,by,boardId,'member')).id;
   const tiles=await tilesOf(db,board);
   tiles.splice(tileAt(tiles,tileId),1);
   return keep(db,by,board,tiles);
  }),
});
