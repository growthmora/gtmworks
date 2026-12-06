import { readdirSync } from 'node:fs';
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
