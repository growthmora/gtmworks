// The Routines each Agent's profile runs now, as the web server last read them for a Company (#1035, spec #1032). The
// worker no longer copies them into a table every 15 seconds: the sidebar's poll asks for a read behind its answer
// (lib/routine-runs.mjs), and this module holds the last answer for a short time so the poll never waits on the Engine.
// An answer older than two minutes counts as no Routine running, and a read that failed keeps the last answer to age out
// that way, so a face never lies for long. The map is on the process's global, so a server render and a route handler
// share one answer however Next.js splits them.
const freshFor=15000;
const staleFor=120000;
const store=Symbol.for('gtmworks.running-routines');
/** @typedef {{at:number,routines:Record<string,{routine_id:string,started_at:string}[]>,reading?:boolean}} Held */
/** @type {Map<string,Held>} */
const held=globalThis[store]??(globalThis[store]=new Map());

/**
 * What the web server last read for a Company, or none once it is older than two minutes. Never asks the Engine.
 * @param {string} company @param {number} [now]
 * @returns {Record<string,{routine_id:string,started_at:string}[]>}
 */
export function heldRoutines(company,now=Date.now()) {
 const found=held.get(company);
 return found&&now-found.at<staleFor?found.routines:{};
}

/**
 * Claims the next read for a Company when the answer held is 15 seconds old and no read of it is going: false when one
 * is, so a poll every 5 seconds asks the Engine once per 15 seconds.
 * @param {string} company @param {number} [now] @returns {boolean}
 */
export function beginRoutinesRead(company,now=Date.now()) {
 const found=held.get(company);
 if(found?.reading||(found&&now-found.at<freshFor)) return false;
 held.set(company,{at:found?.at??0,routines:found?.routines??{},reading:true});
 return true;
}

/**
 * Keeps a read's answer from now; null keeps the answer held (a read that failed), so it ages out rather than counting
 * as no Routine.
 * @param {string} company @param {Record<string,{routine_id:string,started_at:string}[]>|null} routines @param {number} [now]
 */
export function endRoutinesRead(company,routines,now=Date.now()) {
 const found=held.get(company);
 held.set(company,routines?{at:now,routines}:{at:found?.at??0,routines:found?.routines??{}});
}

/** Forgets every held answer, so the next read asks the Engine (tests). */
export function forgetRunningRoutines() { held.clear(); }
