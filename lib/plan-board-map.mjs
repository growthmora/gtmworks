import { coordinateOf, mapLayerOf, onThisMachine } from '../addons/plan-board/contract.mjs';
import { repositoryUrl } from './repository.mjs';

// The Plan board's map (#1389, spec #1365 stories 49 and 73): the tiles a board's Map view and a card's location are
// drawn from, and the places a location is searched in. Both are OpenStreetMap's unless the install names other
// addresses, as install-wide settings of the install owner in .env.install (docs/plan-board-map.md); no key is needed or
// kept. The browser draws the tiles from the address the gate passes the Add-on (contract.mjs gateHeaders.map), each
// layer with its attribution; a search is the gate's own answer, so only gtmworks's web server reaches the place search,
// within its usage policy: one request a second at most from the whole install, an application named in User-Agent, no
// search as a person types (the page searches when they press Enter), and every answer cached.
//
// - PLAN_BOARD_MAP_TILES: the street tiles' address, with {z}, {x} and {y} (OpenStreetMap's own by default), and
//   PLAN_BOARD_MAP_ATTRIBUTION its attribution, which another's tiles need: without it they are not drawn.
// - PLAN_BOARD_MAP_SATELLITE and PLAN_BOARD_MAP_SATELLITE_ATTRIBUTION: a satellite layer, where the install has one;
//   none by default, as OpenStreetMap has none.
// - PLAN_BOARD_MAP_SEARCH: the place search's address (OpenStreetMap's Nominatim by default), or `off` for none.

/** OpenStreetMap's own tiles, its attribution and the page that says how its data may be used. */
const streetDefault=Object.freeze({tiles:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',attribution:'© OpenStreetMap contributors',link:'https://www.openstreetmap.org/copyright',maxZoom:19});
/** OpenStreetMap's place search. */
const searchDefault='https://nominatim.openstreetmap.org';
/** How the install's server names itself to the place search, as its policy asks. */
const userAgent=`gtmworks-plan-board (self-hosted; ${repositoryUrl})`;
/** The least time between two requests to the place search, from the whole install: its policy's one a second, and a margin. */
const spacing=1100;
/** How many searches may wait their turn; one more is refused rather than queued without end. */
const longestQueue=20;
/** How long an answer is kept, and how many are. */
const keptFor=24*60*60*1000, keptAtMost=1000;
/** The longest search passed on, and how many places an answer holds. */
const longestQuery=200, placesAtMost=5;

/**
 * The install's map layers, as the gate passes them to the Add-on: the street layer (OpenStreetMap's, or the one the
 * install names) and a satellite one where the install has it. A layer the install names wrongly is left out: the
 * street layer is then OpenStreetMap's own. @returns {{street:NonNullable<ReturnType<typeof mapLayerOf>>,satellite:ReturnType<typeof mapLayerOf>}}
 */
export function mapLayers(env=process.env) {
 const named=env.PLAN_BOARD_MAP_TILES?.trim();
 const street=named?mapLayerOf({tiles:named,attribution:env.PLAN_BOARD_MAP_ATTRIBUTION?.trim()??''}):null;
 const satellite=env.PLAN_BOARD_MAP_SATELLITE?.trim()?mapLayerOf({tiles:env.PLAN_BOARD_MAP_SATELLITE.trim(),attribution:env.PLAN_BOARD_MAP_SATELLITE_ATTRIBUTION?.trim()??''}):null;
 return {street:street??/** @type {NonNullable<ReturnType<typeof mapLayerOf>>} */(mapLayerOf(streetDefault)),satellite};
}
/** The install's map layers as the gate's header carries them, and whether it searches places. */
export const mapHeader=(env=process.env)=>Buffer.from(JSON.stringify({...mapLayers(env),search:Boolean(placeSearch(env))})).toString('base64url');

/**
 * Where the install's place search answers: OpenStreetMap's, or the address the install names (https, or http on this
 * machine alone, a test's fake); null when the install turned it off or named an address that is neither.
 * @returns {string|null}
 */
export function placeSearch(env=process.env) {
 const named=env.PLAN_BOARD_MAP_SEARCH?.trim();
 if(named==='off') return null;
 try {
  const url=new URL(named||searchDefault);
  return url.protocol==='https:'||(url.protocol==='http:'&&onThisMachine(url))?url.href.replace(/\/$/,''):null;
 } catch { return null; }
}

/** @typedef {{name:string,address:string,lat:number,lng:number}} Place */
/** A place as the search describes it, as a location is kept: a name, its address, and its point. Null for anything else. @param {any} found @returns {Place|null} */
export function placeFrom(found) {
 const lat=coordinateOf(found?.lat), lng=coordinateOf(found?.lon);
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180) return null;
 const address=typeof found?.display_name==='string'?found.display_name.replace(/\s+/g,' ').trim().slice(0,500):'';
 const name=(typeof found?.name==='string'&&found.name.trim()?found.name:address.split(',')[0]??'').replace(/\s+/g,' ').trim().slice(0,200);
 return name?{name,address,lat,lng}:null;
}

/** The answers kept, by what was asked, with when each was kept. @type {Map<string,{at:number,places:Place[]}>} */
const kept=new Map();
/** The searches in line for the place search, when the last request was sent, and how many wait. */
let line=Promise.resolve(), lastSent=-Infinity, waiting=0;
/** The searches being asked now, by what was asked, so the same one asked again meanwhile waits for it. @type {Map<string,Promise<{places:Place[]}|{busy:true}|null>>} */
const asking=new Map();
const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));
/**
 * Waits its turn, keeping the install's requests a second apart: one at a time, each waiting until a second has passed
 * since the last was really sent, however late its timer fires. False when too many already wait.
 */
async function turn() {
 if(waiting>=longestQueue) return false;
 waiting++;
 const mine=line.then(async()=>{
  for(let gap=lastSent+spacing-Date.now();gap>0;gap=lastSent+spacing-Date.now()) await sleep(gap);
  lastSent=Date.now();
 });
 line=mine;
 await mine;
 waiting--;
 return true;
}

/**
 * Places for a location: those a search finds (`q`), or the one at a point (`lat`, `lng`), in the person's language; from
 * what was kept when the same was asked in the last day. `{places}`, or `{busy:true}` when too many searches wait,
 * or null when the search did not answer well or nothing usable was asked.
 * @param {string} origin the place search's address (placeSearch) @param {{q?:string|null,lat?:string|null,lng?:string|null,language:'en'|'ar'}} asked
 * @returns {Promise<{places:Place[]}|{busy:true}|null>}
 */
export async function searchPlaces(origin,asked,fetching=fetch) {
 const q=String(asked.q??'').replace(/\s+/g,' ').trim().slice(0,longestQuery);
 const lat=Number(asked.lat), lng=Number(asked.lng);
 const point=asked.lat!=null&&asked.lng!=null&&asked.lat!==''&&asked.lng!==''&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
 if(!q&&!point) return null;
 const path=q?`/search?${new URLSearchParams({q,format:'jsonv2',limit:String(placesAtMost),'accept-language':asked.language})}`
  :`/reverse?${new URLSearchParams({lat:lat.toFixed(6),lon:lng.toFixed(6),format:'jsonv2','accept-language':asked.language})}`;
 const key=`${origin}${path}`;
 const was=kept.get(key);
 if(was&&Date.now()-was.at<keptFor) return {places:was.places};
 const already=asking.get(key);
 if(already) return already;
 const answer=sentInTurn(key,Boolean(q),fetching).finally(()=>asking.delete(key));
 asking.set(key,answer);
 return answer;
}
/** One search sent in its turn, and its answer kept. @param {string} key @param {boolean} byWords @param {typeof fetch} fetching @returns {Promise<{places:Place[]}|{busy:true}|null>} */
async function sentInTurn(key,byWords,fetching) {
 if(!(await turn())) return {busy:true};
 let found;
 try {
  const answer=await fetching(key,{headers:{'user-agent':userAgent,accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!answer.ok) { await answer.body?.cancel(); return null; }
  found=await answer.json();
 } catch { return null; }
 const places=(byWords?(Array.isArray(found)?found:[]):found&&!found.error?[found]:[]).map(placeFrom).filter(place=>place!==null).slice(0,placesAtMost);
 if(kept.size>=keptAtMost) kept.delete(/** @type {string} */(kept.keys().next().value));
 kept.set(key,{at:Date.now(),places});
 return {places};
}
/** Forgets every answer kept and every turn taken (tests only). */
export function forgetPlaces() { kept.clear(); asking.clear(); line=Promise.resolve(); lastSent=-Infinity; waiting=0; }
