import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// The Plan board's words (#1821): a catalogue per area of the board, `messages/<area>.en.json`, read together when the
// Add-on starts. A new area adds its own file and edits no other, so two pull requests that add words never meet in one
// file. The interface is English only (ADR 0070), so a catalogue in another language is refused. A word is said once in
// the whole Add-on: the Add-on refuses to start otherwise (pages.mjs), and tests/plan-board-messages.test.mjs fails it
// first. This module names no folder of its own (no import.meta), so the browser specs read the catalogues with it too.
const named=/^([a-z][a-z-]*)\.en\.json$/;

/**
 * Every catalogue file of a folder, by its area, and every way they disagree, as sentences: a file not named
 * `<area>.en.json`, a word twice in one file or in two areas, or a word that is not a sentence.
 * @param {string} from the folder, the Add-on's `messages/`
 */
export function readCatalogues(from) {
 /** @type {string[]} */
 const faults=[];
 /** @type {Record<'en',Record<string,string>>} */
 const catalogues={en:Object.create(null)};
 /** @type {Map<string,string>} */
 const saidIn=new Map();
 for(const name of readdirSync(from).sort()) {
  const match=named.exec(name);
  if(!match) { faults.push(`${name} is not named <area>.en.json: the interface is English only (ADR 0070)`); continue; }
  const [,area]=match;
  const text=readFileSync(join(from,name),'utf8');
  // JSON.parse keeps the last of two equal keys: a word said twice in one file is found in its text.
  const keys=[...text.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?/g)].filter(token=>token[2]).map(token=>JSON.parse(`"${token[1]}"`));
  for(const key of new Set(keys.filter((key,at)=>keys.indexOf(key)!==at))) faults.push(`${key} is twice in ${name}`);
  // A word's key is any string, `constructor` too: the words are read into objects with no prototype.
  const words=Object.assign(Object.create(null),JSON.parse(text));
  for(const [key,value] of Object.entries(words)) {
   if(typeof value!=='string') faults.push(`${key} of ${area} is not a sentence`);
   const before=saidIn.get(key);
   if(before) faults.push(`${key} is in both ${before} and ${area}`); else saidIn.set(key,area);
   if(!Object.hasOwn(catalogues.en,key)) catalogues.en[key]=value;
  }
 }
 return {catalogues,faults};
}

/**
 * The words of a folder of catalogues, refused when they disagree.
 * @param {string} from @returns {Record<'en',Record<string,string>>}
 */
export function cataloguesOf(from) {
 const {catalogues,faults}=readCatalogues(from);
 if(faults.length) throw new Error(`The Plan board's catalogues disagree: ${faults.join('; ')}`);
 return catalogues;
}
