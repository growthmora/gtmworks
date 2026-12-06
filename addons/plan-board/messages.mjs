import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// The Plan board's words (#1821): a catalogue per area of the board, `messages/<area>.en.json` and `<area>.ar.json`,
// read together when the Add-on starts. A new area adds its own two files and edits no other, so two pull requests that
// add words never meet in one file. A word is said once in the whole Add-on and in both languages: the Add-on refuses to
// start otherwise (pages.mjs), and tests/plan-board-messages.test.mjs fails it first. This module names no folder of its
// own (no import.meta), so the browser specs read the catalogues with it too.
const languages=/** @type {const} */(['en','ar']);
const named=/^([a-z][a-z-]*)\.(en|ar)\.json$/;

/**
 * Every catalogue file of a folder, by its area and language, and every way they disagree, as sentences: a file not
 * named `<area>.<language>.json`, an area with one language alone, a word twice in one file or in two areas, or a word in one language alone.
 * @param {string} from the folder, the Add-on's `messages/`
 */
export function readCatalogues(from) {
 /** @type {string[]} */
 const faults=[];
 /** @type {Map<string,Partial<Record<'en'|'ar',Record<string,string>>>>} */
 const areas=new Map();
 for(const name of readdirSync(from).sort()) {
  const match=named.exec(name);
  if(!match) { faults.push(`${name} is not named <area>.en.json or <area>.ar.json`); continue; }
  const [,area,language]=match;
  const text=readFileSync(join(from,name),'utf8');
  // JSON.parse keeps the last of two equal keys: a word said twice in one file is found in its text.
  const keys=[...text.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?/g)].filter(token=>token[2]).map(token=>JSON.parse(`"${token[1]}"`));
  for(const key of new Set(keys.filter((key,at)=>keys.indexOf(key)!==at))) faults.push(`${key} is twice in ${name}`);
  // A word's key is any string, `constructor` too: the words are read into objects with no prototype.
  const words=Object.assign(Object.create(null),JSON.parse(text));
  areas.set(area,{...areas.get(area),[language]:words});
 }
 /** @type {Record<'en'|'ar',Record<string,string>>} */
 const catalogues={en:Object.create(null),ar:Object.create(null)};
 /** @type {Map<string,string>} */
 const saidIn=new Map();
 for(const [area,both] of areas) {
  for(const language of languages) if(!both[language]) faults.push(`${area} has no ${language} catalogue`);
  for(const language of languages) for(const [key,value] of Object.entries(both[language]??{})) {
   const other=languages.find(one=>one!==language);
   if(other&&both[other]&&!Object.hasOwn(both[other],key)) faults.push(`${key} of ${area} is in ${language} and not in ${other}`);
   if(typeof value!=='string') faults.push(`${key} of ${area} in ${language} is not a sentence`);
   if(language==='en') {
    const before=saidIn.get(key);
    if(before) faults.push(`${key} is in both ${before} and ${area}`); else saidIn.set(key,area);
   }
   if(!Object.hasOwn(catalogues[language],key)) catalogues[language][key]=value;
  }
 }
 return {catalogues,faults};
}

/**
 * The words of a folder of catalogues in each language, refused when they disagree.
 * @param {string} from @returns {Record<'en'|'ar',Record<string,string>>}
 */
export function cataloguesOf(from) {
 const {catalogues,faults}=readCatalogues(from);
 if(faults.length) throw new Error(`The Plan board's catalogues disagree: ${faults.join('; ')}`);
 return catalogues;
}
