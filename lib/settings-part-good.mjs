// Whether a Settings part's answer is a good read in its own shape (#2997): one definition, asked by the web process
// before it keeps a read (app/api/settings-parts/route.ts, lib/settings-part-kept.mjs) and by the browser before it shows
// one over the last good read (app/settings-part-read.tsx), so neither keeps what the other would refuse. The shape a part
// comes back in when the Engine did not answer it is a failed read, never a value to keep over a good one.
//
// A part not named here is good in any shape but the Engine's own failure states (`unread` in lib/settings-part-kept.mjs).

/** @type {Record<string,(data:any)=>boolean>} */
const shapes={
 // A read whose sign-ins are unknown (an Engine that is up but did not answer in time, #2610) is a failed read, asked
 // again. A stopped Engine's answer (`noEngine`, #3006) is a definite one: it replaces the list a browser kept.
 signIns:data=>data?.noEngine===true||data?.profiles!=null&&data?.signIns!=null,
 // The keys found out of usage, from each Agent's own pool and the shared space's (#2965, #3406): read apart from the
 // sign-ins, so a pool that does not answer holds back no subscription row. None out (`[]`) is a good read; no pool read
 // (`null`) is not.
 keysOut:data=>data?.noEngine===true||Array.isArray(data?.keysOut),
 // The Models part: each Agent's facts as its profile holds them. Choices that could not be read are null inside it and
 // said so by their own picker (#3020); the part is unread only when its profiles' models are.
 models:data=>data?.models!=null,
 images:data=>Array.isArray(data?.options),
 agentModel:data=>data?.models!=null,
 keys:data=>data!=null&&data.keys!=null,
 providers:data=>data!=null,
 speech:data=>data?.missing!=null,
 // The Company's saved sign-ins (#5403): a vault that cannot be opened is a definite answer, shown in the list's place.
 savedSignIns:data=>data?.state==='found'&&Array.isArray(data.signIns)||data?.state==='unopened',
 // Settings › Tools: the tools' keys, and a backend's picker with what each Agent holds.
 toolKeys:data=>Array.isArray(data?.keys),
 webSearch:data=>Array.isArray(data?.options)&&Array.isArray(data?.agents),
 videoBackend:data=>Array.isArray(data?.options)&&Array.isArray(data?.agents),
 companyArchive:data=>data?.state==='found'&&Array.isArray(data.agents),
};

/** Whether `data` is a good read of `part` in its own shape. @param {string} part @param {unknown} data */
export const goodInShape=(part,data)=>Object.hasOwn(shapes,part)?shapes[part](data):true;

// A good read that still says something is missing (#3109): a stopped Engine's sign-ins or quota (`noEngine`), a quota
// with some Agent's own pool unread (`agentsUnread`, #3430), and Models whose choices are unread while every Engine call
// answered (`default.options: null`, or an Agent's own `options: null`, lib/engine-settings.mjs readCompanyModels), or
// whose usage is being read for a new account (#4163). Each replaces what is shown, as a good read does, and is asked
// again on the failed-read pause while the part is open (app/settings-part-read.tsx), so an open tab follows the Engine
// coming back, the choices being read or the new account's own usage landing; it is never turned back into a failed read
// that keeps the list before it.
/** @type {Record<string,(data:any)=>boolean>} */
const usageReading=usage=>!!usage&&(Object.values(usage.providers??{}).includes('reading')||Object.values(usage.accounts??{}).includes('reading'));
const waiting={
 signIns:data=>data?.noEngine===true,
 // A quota read in which some Agent's own pool was unread (#3430) is good, and asked again until that pool answers.
 keysOut:data=>data?.noEngine===true||data?.agentsUnread===true,
 models:data=>data?.models!=null&&(data.models.default?.options===null||usageReading(data.models.usage)),
 savedSignIns:data=>data?.state==='unopened',
 agentModel:data=>data?.models!=null&&(data.models.agents??[]).some((/** @type {any} */agent)=>agent?.options===null),
};

/** Whether a good read `data` of `part` is still asked again while it is shown. @param {string} part @param {unknown} data */
export const waitingInShape=(part,data)=>Object.hasOwn(waiting,part)?waiting[part](data):false;

/** A definite answer: good though an Engine call inside it did not answer, as a stopped Engine's refused connection is
 * what says it is stopped (#3006). @param {string} part @param {unknown} data */
const definiteRead=(part,data)=>(part==='signIns'||part==='keysOut')&&/** @type {{noEngine?:unknown}|null} */(data)?.noEngine===true;

/** What the route does with one read: keep it (`good`), and whether to tell the browser an Engine call inside it did not
 * answer (`partial`). `answered` is whether every Engine call of the read answered well (measuredRead).
 * @param {string} part @param {unknown} data @param {boolean} answered */
export function settledRead(part,data,answered) {
 const definite=definiteRead(part,data);
 return {good:definite||answered&&goodInShape(part,data),partial:!definite&&!answered};
}
