// The tiles of Numbers and their layout (#4202): a fixed list, the order a Company keeps them in and those it took off the
// page. One layout for the whole Company, as a Plan board's Dashboard has; an Administrator or a Manager changes it
// (app/api/numbers/layout), one change at a time, each made on what is kept then, so two people's changes both stay.
// Every tile is of the connected apps' figures, which are money: a Contributor and a Viewer are drawn none of them.

/** The figures at the top. */
const figureTiles = Object.freeze(/** @type {const} */(['spend', 'leads', 'sales', 'costPerSale', 'revenue', 'costPerLead']));
/** Every tile, in the first layout's order. public.numbers_layouts holds the same names; a new tile is added there too. */
export const numbersTiles = Object.freeze(/** @type {const} */([...figureTiles, 'days', 'channels', 'campaigns']));
/** @typedef {typeof numbersTiles[number]} Tile */
/** @typedef {{order:Tile[],hidden:Tile[]}} Layout every tile in its order, and those not on the page */
/** @typedef {Layout&{revision:number}} KeptLayout */
/** @typedef {{reset:true}|{tile:Tile,shown:boolean}|{tile:Tile,before:Tile|null}} TilesChange the first layout again, a tile put on the page or taken off it, or a tile moved before another or to the end */

/** @returns {name is typeof figureTiles[number]} @param {Tile} name */
export const isFigure = name => /** @type {readonly string[]} */(figureTiles).includes(name);
/** @returns {name is Tile} @param {unknown} name */
const isTile = name => /** @type {readonly unknown[]} */(numbersTiles).includes(name);

/** The layout kept, each tile in it once; with none kept, the first layout. A tile it does not name stands at the end.
 * @param {{tiles?:unknown,hidden?:unknown}|null|undefined} [kept] @returns {Layout} */
export function layoutOf(kept) {
 const known = (/** @type {unknown} */ list) => Array.isArray(list) ? [...new Set(list.filter(isTile))] : [];
 const order = known(kept?.tiles);
 return { order: [...order, ...numbersTiles.filter(tile => !order.includes(tile))], hidden: known(kept?.hidden) };
}

/** One change asked for, or null for anything else. @param {any} asked @returns {TilesChange|null} */
export function changeOf(asked) {
 if (!asked || typeof asked !== 'object') return null;
 const { reset, tile, shown, before } = asked, says = Object.keys(asked).length;
 if (says === 1 && reset === true) return { reset };
 if (says !== 2 || !isTile(tile)) return null;
 if (typeof shown === 'boolean') return { tile, shown };
 return before === null || isTile(before) && before !== tile ? { tile, before } : null;
}

/** @param {Layout} layout @param {TilesChange} change @returns {Layout} */
export function changed({ order, hidden }, change) {
 if ('reset' in change) return layoutOf();
 const { tile } = change;
 if ('shown' in change) return { order, hidden: [...hidden.filter(one => one !== tile), ...(change.shown ? [] : [tile])] };
 const rest = order.filter(one => one !== tile), at = change.before === null ? rest.length : rest.indexOf(change.before);
 return { order: rest.toSpliced(at, 0, tile), hidden };
}

// How the figures that stand together fill their rows, four to a row at most and no row left with a hole.
const rows = [[], [1], [2], [3], [4], [3, 2], [4, 2]];
/** Each tile with its width, of twelve, and whether it stands alone in the last row of two.
 * @param {Tile[]} tiles @returns {{tile:Tile,span:number,alone:boolean}[]} */
export function tileWidths(tiles) {
 return tiles.map((tile, at) => {
  if (!isFigure(tile)) return { tile, span: 12, alone: true };
  let first = at, past = at + 1;
  while (first > 0 && isFigure(tiles[first - 1])) first--;
  while (past < tiles.length && isFigure(tiles[past])) past++;
  const [top, under] = rows[past - first];
  return { tile, span: 12 / (at - first < top ? top : under), alone: at === past - 1 && (past - first) % 2 === 1 };
 });
}

/** The Company's layout, for whoever may see its figures (row-level security); null when it could not be read.
 * @param {any} db @param {string} company @returns {Promise<KeptLayout|null>} */
export async function readNumbersLayout(db, company) {
 const { data, error } = await db.from('numbers_layouts').select('tiles,hidden,revision').eq('company_id', company).maybeSingle();
 return error ? null : { ...layoutOf(data), revision: data?.revision ?? 0 };
}

// How many times one change is made again on what another person kept meanwhile.
const tries = 5;
/** One change made on the layout kept now and kept only over it (public.set_numbers_layout).
 * @param {any} db @param {{company:string,change:TilesChange}} asked @returns {Promise<KeptLayout|null>} null when it was not kept */
export async function changeNumbersLayout(db, { company, change }) {
 for (let tried = 0; tried < tries; tried++) {
  const kept = await readNumbersLayout(db, company);
  if (!kept) return null;
  const { order, hidden } = changed(kept, change);
  const { data, error } = await db.rpc('set_numbers_layout', { c: company, tiles: order, hidden, was: kept.revision });
  if (error) return null;
  if (data !== null) return { order, hidden, revision: data };
 }
 return null;
}
