// How long a Task may sit in a column before the Engine's own Kanban page draws it with an amber and then a red border
// (#2156; Hermes v0.23.0, plugins/kanban/dashboard/dist/index.js: STALENESS and stalenessClass). The Engine publishes these
// in its page's script only, no route answers them, so this table is that table, read by this one function and pinned by
// tests/board-stale.test.mjs: a later pinned Engine that moves a threshold changes it here and nowhere else.
//
// Seconds. Only Ready, Running, Blocked and Todo go stale; a Running Task's age counts from its current Run's start, any
// other Task's from when it was made.
const hour=60*60;
const day=24*hour;
export const staleness=/** @type {const} */({
 ready:{amber:hour,red:day},
 running:{amber:10*60,red:hour},
 blocked:{amber:hour,red:day},
 todo:{amber:7*day,red:30*day},
});

/**
 * The border a Task gets: 'red', 'amber' or null.
 * @param {string} status @param {{created:number|null,started:number|null}|null|undefined} age the Engine's own age of the
 * Task, in seconds (`age.created_age_seconds`, `age.started_age_seconds`)
 * @returns {'amber'|'red'|null}
 */
export function staleOf(status,age) {
 const tier=Object.hasOwn(staleness,status)?staleness[/** @type {keyof typeof staleness} */(status)]:null;
 const seconds=status==='running'?age?.started:age?.created;
 if(!tier||seconds===null||seconds===undefined) return null;
 return seconds>=tier.red?'red':seconds>=tier.amber?'amber':null;
}
