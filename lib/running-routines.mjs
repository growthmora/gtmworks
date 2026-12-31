// The Routines each Agent's profile runs now, as the web server last read them for a Company (#1035, spec #1032). The
// worker no longer copies them into a table every 15 seconds: the sidebar's poll asks for a read behind its answer
// (lib/routine-runs.mjs), and this module holds the last answer for a short time so the poll never waits on the Engine.
// The answer is kept per Engine profile, as the database's rows were, and dated when that profile's own read answered: a
// profile the Engine answered replaces its runs (an empty answer clears them at once), while a profile it did not answer
// keeps its last runs, which count until two minutes after they were read -- so a slow or failed read of another profile
// cannot make this one look newer, and a failed one never stops its Agent working at once. A cached run is also left out
// once it is six hours old, as a read would leave it out, and an answer for a Company that stops polling is dropped once
// it has aged out. A read that could not be made at all is throttled by its attempt, not by the answer's age, so a
// failing database is asked at most once per 15 seconds however many browsers poll. The map is on the process's global,
// so a server render and a route handler share one answer however Next.js splits them.
const freshFor=15000;
const staleFor=120000;
/** A run the Engine still lists as active this long after it started is one it lost, so it never holds its Agent working. */
export const longestRun=6*3600*1000;
// A Company's id from a URL or a row may differ in case; PostgreSQL and the face read use the lowercase form, so the
// held answer is keyed by it too.
const keyOf=company=>String(company).toLowerCase();
const store=Symbol.for('gtmworks.running-routines');
/** A running Routine, or a running Task (which the Engine itself ends when its worker is lost). @typedef {{routine_id?:string,task_id?:string,started_at:string}} Run */
/** @typedef {{agent:string,at:number,runs:Run[]}} ProfileHeld */
/** @typedef {{readAt:number,reading?:boolean,profiles:Record<string,ProfileHeld>}} Held */
/** @type {Map<string,Held>} */
const held=globalThis[store]??(globalThis[store]=new Map());

// Drops a Company that stopped polling: none of its answers is younger than two minutes and no read of it is going. Its
// attempt is given a moment first, so a Company with no profiles is not read again on every poll. Asks the Engine nothing.
function prune(now) {
 for(const [company,entry] of held) {
  if(entry.reading||now-entry.readAt<freshFor) continue;
  if(Object.values(entry.profiles).every(profile=>now-profile.at>=staleFor)) held.delete(company);
 }
}

/**
 * What the web server last read for a Company, by Agent: each profile's runs while they are younger than two minutes and
 * the run is younger than six hours. Never asks the Engine.
 * @param {string} company @param {number} [now]
 * @returns {Record<string,Run[]>}
 */
export function heldRoutines(company,now=Date.now()) {
 company=keyOf(company);
 prune(now);
 const found=held.get(company); const agents={};
 if(found) for(const entry of Object.values(found.profiles)) {
  if(now-entry.at>=staleFor) continue;
  const runs=entry.runs.filter(run=>run.task_id||now-Date.parse(run.started_at)<longestRun);
  if(runs.length) agents[entry.agent]=runs;
 }
 return agents;
}

/**
 * Claims the next read for a Company when the last attempt is 15 seconds old and no read of it is going: false when one
 * is, so a poll every 5 seconds asks the Engine once per 15 seconds, even while reads fail.
 * @param {string} company @param {number} [now] @returns {boolean}
 */
export function beginRoutinesRead(company,now=Date.now()) {
 company=keyOf(company);
 prune(now);
 const found=held.get(company);
 if(found?.reading||(found&&now-found.readAt<freshFor)) return false;
 held.set(company,{readAt:found?.readAt??0,profiles:found?.profiles??{},reading:true});
 return true;
}

/**
 * Publishes one profile's answer while the Company's read is still going, so the read of later profiles -- however long
 * each takes -- cannot let this one expire before it is seen. The answer keeps the time its own read returned; the
 * attempt is stamped when the whole read ends.
 * @param {string} company @param {string} profile @param {ProfileHeld} answer
 */
export function holdRoutineAnswer(company,profile,answer) {
 company=keyOf(company);
 const found=held.get(company);
 held.set(company,{readAt:found?.readAt??0,profiles:{...(found?.profiles??{}),[profile]:{agent:answer.agent,at:answer.at,runs:answer.runs}},reading:found?.reading});
}

/**
 * Keeps a read's answer: each Engine profile it answered for replaces its runs at the time that profile's own read
 * answered (`at`), and one it did not answer for keeps its last runs and their age. A read that could not be made
 * (`profiles` null) keeps every profile to age out. Either way the attempt is stamped now, so the next read is no
 * sooner than 15 seconds away.
 * @param {string} company @param {Record<string,ProfileHeld>|null} profiles @param {number} [now]
 */
export function endRoutinesRead(company,profiles,now=Date.now()) {
 company=keyOf(company);
 const found=held.get(company);
 const next={...(found?.profiles??{})};
 if(profiles) for(const [profile,answer] of Object.entries(profiles)) next[profile]={agent:answer.agent,at:answer.at,runs:answer.runs};
 for(const [profile,entry] of Object.entries(next)) if(now-entry.at>=staleFor) delete next[profile];
 held.set(company,{readAt:now,profiles:next});
 prune(now);
}

/** The Companies the process still holds an answer for (tests: an inactive one is evicted as it ages). */
export function heldCompanies() { return [...held.keys()]; }

/** Forgets every held answer, so the next read asks the Engine (tests). */
export function forgetRunningRoutines() { held.clear(); }
