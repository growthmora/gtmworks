import { readFileSync, writeFileSync } from 'node:fs';

// This web process's place while two versions of gtmworks run side by side (#4495, ADR 0088), in a file of its own
// container, so a container Docker starts again takes up the place it had and not the one its settings name:
//
//   role=owner|page     what it starts as (lib/web-role.mjs); none is the owner
//   holder=<address>    a page process: who holds, and is passed what is the holder's
//   from=<address>      an owner: the process it took over from, which holds again once this one is gone
//   beside=<address>    an owner that holds by itself: the other process of the switch, whose container may still be there
//   plan-board=<address> the Plan board Add-on of its own version, since the install's name for it is both versions'
//
// The Updater writes it into a container before its first start (scripts/pages-switch.sh); the process writes its own turns
// (lib/takeover.mjs). It names addresses on the install's network and no key. With no file, as on every install whose
// versions follow one another, nothing here changes anything.
//   GTMWORKS_WEB_PLACE   the file, named by the image alone; unset, there is none

/** @typedef {{as?:'owner'|'page',holder?:string,from?:string,beside?:string,planBoard?:string}} Place */
const names=/** @type {const} */({as:'role',holder:'holder',from:'from',beside:'beside',planBoard:'plan-board'});
/** An address of a process on the install's network. @param {unknown} value */
export const addressIn=value=>typeof value==='string'&&/^http:\/\/[\w.:[\]-]+$/.test(value)?value:null;

/** @param {string} text @returns {Place} */
function placeIn(text) {
 const lines=new Map(text.split('\n').map(line=>{ const at=line.indexOf('='); return [line.slice(0,at),line.slice(at+1).trim()]; }));
 const as=lines.get(names.as);
 /** @type {Place} */
 const place=as==='page'?{as}:as?{as:'owner'}:{};
 for(const key of /** @type {const} */(['holder','from','beside','planBoard'])) { const at=addressIn(lines.get(names[key])); if(at) place[key]=at; }
 return place;
}
// The process's own, not a bundle's: the web server and each Next bundle load a copy of this module.
/** @type {{place:Place|null}} */
const kept=/** @type {any} */(globalThis)[Symbol.for('gtmworks.webPlace')]??={place:null};
/** @returns {Place} */
export function webPlace() {
 if(!kept.place) { kept.place={}; try { if(process.env.GTMWORKS_WEB_PLACE) kept.place=placeIn(readFileSync(process.env.GTMWORKS_WEB_PLACE,'utf8')); } catch { /* none was written */ } }
 return kept.place;
}
/** Where the install runs the Plan board Add-on of this process's own version. @param {Record<string,string|undefined>} env */
export const planBoardAddress=env=>{ const named=env.PLAN_BOARD_ADDRESS?.trim(); return named&&env===process.env?webPlace().planBoard??named:named; };
/** The place from here on, in the file too: a field given as null goes. @param {{[Key in keyof Place]?:Place[Key]|null}} changes */
export function setWebPlace(changes) {
 const next=/** @type {Place} */(Object.fromEntries(Object.entries({...webPlace(),...changes}).filter(([,value])=>value)));
 kept.place=next;
 if(!process.env.GTMWORKS_WEB_PLACE) return;
 // Written over, never replaced: the Updater made the file, in a folder that lets no other user replace it.
 try { writeFileSync(process.env.GTMWORKS_WEB_PLACE,Object.entries(names).flatMap(([key,name])=>next[/** @type {keyof Place} */(key)]?[`${name}=${next[/** @type {keyof Place} */(key)]}\n`]:[]).join('')); }
 catch(error) { console.error('The place of this process could not be written:',error instanceof Error?error.message:error); }
}
