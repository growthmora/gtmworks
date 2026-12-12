import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// What each area of the Add-on adds to the whole, found by its files (#1821): app.mjs takes every area's routes from
// routes/, db.mjs every area's store from store/, and pages.mjs its words from messages/ (messages.mjs). So a new area of
// the board is files of its own, and its pull request edits no file another area's also edits; README.md says what each
// file exports. Two areas never answer one path or name one store method (tests/plan-board-areas.test.mjs), so the
// order they are found in changes nothing.
const here=dirname(fileURLToPath(import.meta.url));

/**
 * Every export of the modules of one folder whose name ends in `suffix` and that `is` accepts, by its file and its name,
 * in the files' name order. @template T @param {'routes'|'store'} folder @param {string} suffix
 * @param {(value:unknown)=>value is T} is @param {string} [root] the Add-on's folder
 * @returns {Promise<Array<{file:string,name:string,value:T}>>}
 */
async function areaExports(folder,suffix,is,root=here) {
 const found=[];
 for(const file of readdirSync(join(root,folder)).filter(name=>/^[a-z-]+\.mjs$/.test(name)).sort()) {
  const exported=await import(pathToFileURL(join(root,folder,file)).href);
  for(const [name,value] of Object.entries(exported)) if(name.endsWith(suffix)&&is(value)) found.push({file:`${folder}/${file}`,name,value});
 }
 return found;
}

/** @typedef {import('./routes/requests.mjs').Route} Route */
/** Every area's routes: each `<area>Routes` list of routes/. @param {string} [root] @returns {Promise<Array<{file:string,name:string,value:Route[]}>>} */
export const areaRoutes=root=>areaExports('routes','Routes',/** @returns {value is Route[]} */ value=>Array.isArray(value),root);
/**
 * Every area's store: each `<area>Store` of store/, which takes the store's frame (store/frame.mjs) and gives its methods.
 * @param {string} [root] @returns {Promise<Array<{file:string,name:string,value:(frame:any)=>Record<string,unknown>}>>}
 */
export const areaStores=root=>areaExports('store','Store',/** @returns {value is (frame:any)=>Record<string,unknown>} */ value=>typeof value==='function',root);

// A board's page areas (#1829): each module of public/page/ that says when it starts, `export const starts = { when,
// after }` on one line, is an area of a board's page. The Add-on serves page/areas.js, written here, which imports them
// in the order they start, and page/start.js imports it and sets each one's `start` going in that order; so a new area is
// its own module and no line in a shared file, and the page reads and starts its areas as it did when start.js imported
// each by name, before the page's later scripts (page/split.js, app.js) run. An area that adds its board-menu panel while it is read (templates, collections,
// the calendar link) does so in that same order, before any area starts.
/**
 * When an area starts, in order: the board's own parts (its cards, keys, comments, dragging, sharing); an area that adds
 * its panel to the board menu before the menu is first drawn; the board menu; what is put among the board's tools and
 * under its head once the menu is there; and last the live socket alone, which reads the board and opens its socket once every other area is
 * going, so no other area takes the last moment.
 */
export const startMoments=Object.freeze(['board','menu-panels','menu','after-menu','last']);
/** An area's declaration, on a line of its own. */
const declared=/^export const starts = (\{.*\});$/m;
/**
 * The page areas of a board, in the order they are read and started: by their moment, then by name, each after the
 * areas its `after` names (within its moment or an earlier one). Throws on a moment it does not know, an `after` that
 * names no area or a later moment's, and a circle. @param {string} [root] the Add-on's folder
 * @returns {Array<{name:string,when:string,after:string[]}>}
 */
export function pageAreas(root=here) {
 const folder=join(root,'public/page');
 const areas=readdirSync(folder).filter(file=>/^[a-z-]+\.js$/.test(file)).sort().flatMap(file=>{
  const said=declared.exec(readFileSync(join(folder,file),'utf8'))?.[1];
  if(!said) return [];
  const {when,after=[]}=JSON.parse(said.replace(/'/g,'"').replace(/([a-z]+):/g,'"$1":'));
  const name=file.slice(0,-3);
  if(!startMoments.includes(when)) throw new Error(`page/${file}: starts when '${when}', none of ${startMoments.join(', ')}`);
  return [{name,when,after}];
 });
 const moment=(/** @type {{when:string}} */ area)=>startMoments.indexOf(area.when);
 const last=areas.filter(area=>area.when==='last');
 if(last.length>1) throw new Error(`page/${last.map(area=>area.name).join('.js and page/')}.js both start last: the last moment is the live socket's alone`);
 for(const area of areas) for(const other of area.after) {
  const named=areas.find(one=>one.name===other);
  if(!named) throw new Error(`page/${area.name}.js starts after ${other}, which is no area of the page`);
  if(moment(named)>moment(area)) throw new Error(`page/${area.name}.js starts after ${other}, which starts at a later moment`);
 }
 const waiting=[...areas].sort((one,other)=>moment(one)-moment(other)||(one.name<other.name?-1:1)), placed=[];
 while(waiting.length) {
  const next=waiting.findIndex(area=>area.after.every(other=>placed.some(one=>one.name===other))&&!waiting.some(one=>moment(one)<moment(area)));
  if(next<0) throw new Error(`page areas start after each other in a circle: ${waiting.map(area=>area.name).join(', ')}`);
  placed.push(...waiting.splice(next,1));
 }
 return placed;
}

/**
 * page/areas.js, as the Add-on serves it: a module that imports every page area in the order they start, and exports
 * them in that order (`areas`). @param {string} [root] the Add-on's folder
 */
export function pageAreasModule(root=here) {
 const names=pageAreas(root).map(area=>area.name);
 return '// The board\'s page areas in the order they are read and start, written by ../../areas.mjs (pageAreasModule, #1829).\n'
  +names.map((name,index)=>`import * as area${index} from './${name}.js';\n`).join('')
  +`export const areas = [${names.map((_,index)=>`area${index}`).join(', ')}];\n`;
}
