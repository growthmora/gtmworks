// The verdicts of the isolated pair handoff proof (#3502, spec #3498), judged from what a run recorded and nothing else,
// so a run's evidence file can be judged again later (`node scripts/pair-handoff-verdict.mjs <evidence.json>`) and the
// same checks run on fixed fixtures in tests/pair-handoff-verdict.test.mjs, a passing control and a broken
// counterexample for each. A check with no samples, or a sample it cannot read, is inconclusive, never a pass: a health
// answer alone, or missing evidence, proves nothing (#3502).
//
// The served pair's marker (pinned here, as the ticket asks): `<app build id>+<Add-on image id>`, where the app build id
// is the Next build's own BUILD_ID (read from the HTML a visit is served, which names it) and the Add-on image id is the
// running Plan board container's image (`sha256:…`, first 12 hex characters). A page answer names one app build alone;
// an answer that names two, or none it should, is no pair (`mixed` or `unknown`).
//
// The owner and page modes (pinned here too): `owner` is the one process that holds every stateful piece (Turn sockets,
// Screen control, board and Conversation streams, callbacks, the worker's jobs and timers, the Add-on's mail): it is
// generation A's web process, the install's worker and the Add-on, and it never moves during a switch. `page` is the
// presentation a visit is served (HTML, its scripts and stylesheets, the RSC answers and Server Actions of a page): it is
// the only part that may move to generation B, and only when every invariant below passes.

/** @typedef {'pass'|'fail'|'inconclusive'} Verdict */
/** @typedef {{verdict:Verdict,reason:string,[detail:string]:unknown}} Judged */
/** A probe sample: when it started and ended on the run's monotonic clock (ms), whether it answered as expected, the
 * generation it was served by, and any error or closed connection. @typedef {{at:number,end?:number,ok:boolean,status?:number|string,identity?:string|null,error?:string,closed?:boolean}} Sample */

const pass=(/** @type {string} */ reason,detail={})=>({verdict:/** @type {Verdict} */('pass'),reason,...detail});
const fail=(/** @type {string} */ reason,detail={})=>({verdict:/** @type {Verdict} */('fail'),reason,...detail});
const unknown=(/** @type {string} */ reason,detail={})=>({verdict:/** @type {Verdict} */('inconclusive'),reason,...detail});

/** A probe's measured cadence (median gap between sample starts) and its longest blind interval: the longest time inside
 * the window with no successful answer, counted from the window's start to the first success, between successes, and
 * from the last success to the window's end. @param {Sample[]} samples @param {{from:number,to:number}} window */
export function blindness(samples,window) {
 const inside=samples.filter(sample=>sample.at>=window.from&&sample.at<=window.to).sort((a,b)=>a.at-b.at);
 const gaps=inside.slice(1).map((sample,index)=>sample.at-inside[index].at).sort((a,b)=>a-b);
 const cadence=gaps.length?gaps[Math.floor(gaps.length/2)]:null;
 const answered=inside.filter(sample=>sample.ok).map(sample=>sample.end??sample.at);
 let longest=0, last=window.from;
 for(const at of answered) { longest=Math.max(longest,at-last); last=at; }
 longest=Math.max(longest,window.to-last);
 return {samples:inside.length,errors:inside.filter(sample=>!sample.ok).length,closed:inside.filter(sample=>sample.closed).length,cadence,longestBlind:Math.round(longest)};
}

/** Continuity of one journey: samples at the expected cadence, none failed, no connection closed, and no blind interval
 * longer than the limit. @param {Sample[]} samples @param {{from:number,to:number}} window @param {{cadence:number,blindLimit:number}} limits */
export function continuity(samples,window,limits) {
 const seen=blindness(samples,window);
 // A failure seen is a failure however few or slow the samples were; only a window that saw none is judged on them.
 if(seen.errors) return fail(`${seen.errors} probe answers failed`,seen);
 if(seen.closed) return fail(`${seen.closed} connections closed`,seen);
 if(seen.samples<3||seen.cadence===null) return unknown('too few samples to judge the window',seen);
 if(seen.cadence>limits.cadence*3) return unknown(`the probe ran every ${seen.cadence} ms, not every ${limits.cadence} ms`,seen);
 if(seen.longestBlind>limits.blindLimit) return fail(`a blind interval of ${seen.longestBlind} ms, over ${limits.blindLimit} ms`,seen);
 return pass(`no error, no closed connection, longest blind interval ${seen.longestBlind} ms`,seen);
}

/** Every visit served one generation only, the one allowed at its time: before the switch's commit A alone, after it the
 * allowed set (B for a new visit, A or B for an old tab's own requests). @param {{at:number,identity:string|null|undefined,assets?:{identity:string|null,status:number|string}[]}[]} visits @param {(at:number)=>string[]} allowed */
export function coherentPairs(visits,allowed) {
 if(!visits.length) return unknown('no visit recorded');
 const wrong=[];
 for(const visit of visits) {
  const ok=allowed(visit.at);
  if(!visit.identity||!ok.includes(visit.identity)) { wrong.push({at:visit.at,identity:visit.identity??null,why:'page'}); continue; }
  const bad=(visit.assets??[]).filter(asset=>asset.status!==200||(asset.identity&&asset.identity!==visit.identity));
  if(bad.length) wrong.push({at:visit.at,identity:visit.identity,why:'assets',assets:bad.slice(0,5)});
 }
 return wrong.length?fail(`${wrong.length} of ${visits.length} visits were not one coherent pair`,{wrong:wrong.slice(0,10)}):pass(`${visits.length} visits each served one coherent, allowed pair`);
}

/** Every intended effect is in durable storage exactly once: an effect read back zero times is lost, more than once
 * duplicated. @param {{key:string,count:number|null}[]} effects */
export function exactlyOnce(effects) {
 if(!effects.length) return unknown('no effect recorded');
 const unread=effects.filter(effect=>effect.count===null).map(effect=>effect.key);
 // A lost or duplicated effect read back is a failure, whatever else could not be read; the unread ones are kept.
 const lost=effects.filter(effect=>effect.count===0).map(effect=>effect.key);
 const doubled=effects.filter(effect=>effect.count!==null&&effect.count>1).map(effect=>effect.key);
 if(lost.length||doubled.length) return fail(`${lost.length} lost, ${doubled.length} duplicated`,{lost,doubled,unread});
 if(unread.length) return unknown(`${unread.length} effects were not read back`,{unread});
 return pass(`${effects.length} effects each read back exactly once`);
}

/** The live events a client was sent: every expected one, once, in order, with no gap, on a stream that stayed open
 * through the window it was judged over (a close after the window does not count). @param {string[]} expected
 * @param {string[]} received @param {{closedAt?:number|null,window?:{from:number,to:number}}} [stream] */
export function liveEvents(expected,received,stream={}) {
 if(!expected.length) return unknown('no live event was expected');
 const {closedAt=null,window=null}=stream;
 if(closedAt!==null&&window&&closedAt>=window.from&&closedAt<=window.to) return fail(`the stream closed at ${closedAt} ms, inside its window`,{closedAt});
 const missing=expected.filter(id=>!received.includes(id));
 const doubled=expected.filter(id=>received.filter(seen=>seen===id).length>1);
 const order=received.filter(id=>expected.includes(id));
 const inOrder=order.every((id,index)=>index===0||expected.indexOf(order[index-1])<=expected.indexOf(id));
 if(missing.length) return fail(`${missing.length} live events missing`,{missing});
 if(doubled.length) return fail(`${doubled.length} live events sent twice`,{doubled});
 if(!inOrder) return fail('live events out of order',{order});
 return pass(`${expected.length} live events each received once, in order`);
}

/** An open tab kept its own document: the marker it set when it opened is still there, so nothing reloaded it. A tab
 * asked to move inside the app (`moved` given) must have reached its destination, or the move proves nothing.
 * @param {{opened:string|null,now:string|null,navigations?:number,moved?:boolean}} tab */
export function noForcedNavigation(tab) {
 if(!tab.opened) return unknown('the tab set no marker');
 if(tab.now===null) return unknown('the tab could not be read');
 if(tab.moved===false) return unknown('the tab never reached the page it was moved to');
 return tab.now===tab.opened?pass('the tab kept its document'):fail('the tab was reloaded or navigated away',{navigations:tab.navigations??null});
}

/** Each stateful piece has the same single owner after as before: the same container (id and start time), one of it.
 * @param {Record<string,string|null>} before @param {Record<string,string|null>} after */
export function sameOwners(before,after) {
 const names=Object.keys(before);
 if(!names.length) return unknown('no owner recorded');
 const unread=names.filter(name=>!before[name]||!after[name]);
 if(unread.length) return unknown(`${unread.join(', ')} not read`);
 const moved=names.filter(name=>before[name]!==after[name]);
 return moved.length?fail(`${moved.join(', ')} changed`,{moved}):pass(`${names.join(', ')} unchanged`);
}

/** A candidate that warms with no traffic makes no stateful connection: none to an Engine, the Add-on, the database or
 * any other owner, and accepts none but the gateway's. @param {{remote:string,purpose:string}[]} connections */
export function noCandidateEffects(connections,samples) {
 if(!samples) return unknown('the candidate\'s connections were not sampled');
 return connections.length?fail(`the candidate made ${connections.length} stateful connections while warming with no traffic`,{connections:connections.slice(0,10)}):pass('the candidate made no stateful connection while warming');
}

/** Access did not widen: each denied read stayed refused. A refusal is an answer that denies (401, 403 or 404); an
 * error or no answer decides nothing, so it is inconclusive, never a refusal kept.
 * @param {{what:string,before:number|string,after:number|string}[]} reads */
export function accessUnchanged(reads) {
 if(!reads.length) return unknown('no denied read recorded');
 const denies=(/** @type {number|string} */ status)=>status===401||status===403||status===404;
 const widened=reads.filter(read=>read.after===200||read.before===200||(denies(read.before)&&denies(read.after)&&read.after!==read.before));
 if(widened.length) return fail(`${widened.length} denied reads changed`,{widened});
 const undecided=reads.filter(read=>!denies(read.before)||!denies(read.after));
 if(undecided.length) return unknown(`${undecided.length} reads were not a denial`,{undecided});
 return pass(`${reads.length} denied reads stayed refused`);
}

/** The routing gate before any traffic moves: each attempt to route to a candidate was accepted or refused as it
 * should be (a ready candidate with the pinned pair accepted; an unready one, or one whose pair breaks the pin,
 * refused, and no request routed to it). @param {{what:string,expected:'accepted'|'refused',routed:boolean|null}[]} attempts */
export function routingGate(attempts) {
 if(!attempts.length) return unknown('no routing attempt recorded');
 const unread=attempts.filter(attempt=>typeof attempt.routed!=='boolean');
 if(unread.length) return unknown(`${unread.length} attempts were not read`);
 const wrong=attempts.filter(attempt=>attempt.routed!==(attempt.expected==='accepted'));
 return wrong.length?fail(`${wrong.length} of ${attempts.length} attempts were not decided as they should be`,{wrong:wrong.map(attempt=>attempt.what)}):pass(`${attempts.length} attempts each accepted or refused as they should be`);
}

/** A deliberately broken fixture judged by an ordinary check: it passes when the check caught it (judged it fail) and
 * fails when the check let it through, so a run is no-go when a negative is missed, never because one was caught.
 * @param {Judged} judged */
export function caught(judged) {
 const {verdict,reason,...detail}=judged;
 if(verdict==='fail') return pass(`caught: ${reason}`,detail);
 if(verdict==='pass') return fail(`not caught: ${reason}`,detail);
 return unknown(`could not tell: ${reason}`,detail);
}

/** The run reached its end: every observation it makes was recorded. A run cut short by an error is inconclusive here,
 * so a partial run whose recorded observations all pass is never judged go. @param {boolean} reached */
export function ranToEnd(reached) {
 return reached===true?pass('the run reached its end'):unknown('the run stopped before its end; its observations are partial');
}

/** An invariant the run could not exercise: always inconclusive, with the reason recorded. @param {string} reason */
export function unexercised(reason) { return unknown(reason); }

/** The judgement of a whole run: every invariant passed is go; any failure is no-go; otherwise inconclusive.
 * @param {Record<string,Judged>} verdicts */
export function overall(verdicts) {
 const values=Object.values(verdicts);
 if(!values.length) return 'inconclusive';
 if(values.some(judged=>judged.verdict==='fail')) return 'no-go';
 if(values.some(judged=>judged.verdict==='inconclusive')) return 'inconclusive';
 return 'go';
}

const checks={continuity,coherentPairs,exactlyOnce,liveEvents,noForcedNavigation,sameOwners,noCandidateEffects,accessUnchanged,routingGate,ranToEnd,unexercised};
/** The journeys a run probes throughout, every 100 ms. */
export const journeys=['signed-out page','member page','Add-on API','health'];
const continuityWindows=['warm-up to recovery','an unready candidate and a broken pin','failure after an acknowledged write','failure around the commit','failure after an acknowledged write, with failover'];
/** Every observation a complete run records (`scripts/check-install-pair-handoff.mjs`), by name, with the check that
 * judges it and, for a deliberately broken fixture, `fixture: true`; replay requires each one. */
export const expectedObservations=[
 ...journeys.flatMap(journey=>[...continuityWindows.map(window=>({name:`continuity: ${journey}, ${window}`,check:'continuity'})),{name:`broken fixture: service gap (${journey})`,check:'continuity',fixture:true}]),
 {name:'candidate warms with no side effects',check:'noCandidateEffects'},
 {name:'coherent pairs: probes, new tab and voluntary refresh',check:'coherentPairs'},
 {name:'broken fixture: mixed pair',check:'coherentPairs',fixture:true},
 {name:'old tab: lazily loaded files of its own build',check:'exactlyOnce'},
 {name:'old tab: API after the switch',check:'exactlyOnce'},
 {name:'old tab: Server Action saved exactly once after the switch',check:'exactlyOnce'},
 {name:'old tab: no forced navigation after its Server Action',check:'noForcedNavigation'},
 {name:'old tab: no forced navigation on an in-app move after the switch',check:'noForcedNavigation'},
 {name:'writes during the overlap, read back after rollback',check:'exactlyOnce'},
 {name:'lost acknowledgement and retry: comment exactly once',check:'exactlyOnce'},
 {name:'Agent events exactly once',check:'exactlyOnce'},
 {name:'acknowledged write before B failed, after rollback',check:'exactlyOnce'},
 {name:'in-flight work when B failed',check:'exactlyOnce'},
 {name:'acknowledged write before B failed, with failover',check:'exactlyOnce'},
 {name:'in-flight work when B failed, with failover',check:'exactlyOnce'},
 {name:'competing same-key writes from A and B, serialized by the one owner',check:'exactlyOnce'},
 {name:'Screen control stays exclusive across generations against a second claim',check:'unexercised'},
 {name:'one callback destination',check:'unexercised'},
 {name:'one job, timer and mail owner',check:'unexercised'},
 {name:'broken fixture: duplicate effect',check:'exactlyOnce',fixture:true},
 {name:'broken fixture: lost write (a rewind)',check:'exactlyOnce',fixture:true},
 {name:'board stream on A: every move once, in order, across generations',check:'liveEvents'},
 {name:'broken fixture: missing live event',check:'liveEvents',fixture:true},
 {name:'single owners: gateway, web A, worker, Add-on, Engine, database',check:'sameOwners'},
 {name:'database: roles, grants and migrations unchanged',check:'sameOwners'},
 {name:'one worker, never a second',check:'sameOwners'},
 {name:'one Turn socket owner while B warms',check:'sameOwners'},
 {name:'access: the private board stays refused',check:'accessUnchanged'},
 {name:'routing gate: a ready, pinned candidate accepted; an unready one and a broken pin refused',check:'routingGate'},
 {name:'the run reached its end',check:'ranToEnd'},
];
/** Every verdict of a run judged again from the observations its evidence file holds (`observations.<name>` is
 * `{check, args}`, with `expect: 'fail'` for a deliberately broken fixture, judged by `caught`), never from a verdict
 * written beside them. `coherentPairs`'s allowed set is recorded as `[{from, identities}]`, the identities allowed from
 * each time on. Every expected observation the file lacks, or holds under another check or fixture kind, gets an
 * inconclusive `missing: <name>` verdict, so evidence with any observation left out is never go, while a failure it
 * does hold stays no-go. @param {{observations?:Record<string,{check:string,args:any[],expect?:'fail'}>}} evidence
 * @param {{name:string,check:string,fixture?:boolean}[]} [expected] the observations required, every one of a run by default */
export function judgeAgain(evidence,expected=expectedObservations) {
 /** @type {Record<string,Judged>} */
 const verdicts={};
 for(const [name,{check,args,expect}] of Object.entries(evidence.observations??{})) {
  const judge=/** @type {Record<string,(...args:any[])=>Judged>} */ (checks)[check];
  if(!judge) { verdicts[name]=unknown(`no check named ${check}`); continue; }
  const given=check==='coherentPairs'?[args[0],allowedFrom(args[1])]:args;
  verdicts[name]=expect==='fail'?caught(judge(...given)):judge(...given);
 }
 for(const {name,check,fixture} of expected) {
  const found=evidence.observations?.[name];
  if(!found) verdicts[`missing: ${name}`]=unknown('the evidence does not hold this observation, so the run is incomplete');
  else if(found.check!==check||(found.expect==='fail')!==Boolean(fixture)) verdicts[`missing: ${name}`]=unknown(`recorded as ${found.check}${found.expect==='fail'?' (broken fixture)':''}, not as ${check}${fixture?' (broken fixture)':''}`);
 }
 return verdicts;
}

/** The broken fixtures a run did not catch: every observation expected to fail whose verdict is not a pass of `caught`.
 * @param {{observations?:Record<string,{check:string,args:any[],expect?:'fail'}>}} evidence */
export function missedFixtures(evidence) {
 const verdicts=judgeAgain(evidence);
 return Object.entries(evidence.observations??{}).filter(([name,{expect}])=>expect==='fail'&&verdicts[name].verdict!=='pass').map(([name])=>name);
}
/** @param {{from:number,identities:string[]}[]} steps */
export const allowedFrom=steps=>(/** @type {number} */ at)=>[...steps].filter(step=>step.from<=at).pop()?.identities??[];

// `node scripts/pair-handoff-verdict.mjs <evidence.json>` prints every verdict again; with `--fixtures` it exits 1 when a
// deliberately broken fixture went uncaught, which is what the install area requires of a run.
if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href) {
 const { readFileSync }=await import('node:fs');
 const evidence=JSON.parse(readFileSync(process.argv[2],'utf8'));
 if(process.argv[3]==='--fixtures') {
  const missed=missedFixtures(evidence);
  const fixtures=Object.values(evidence.observations??{}).filter(observed=>observed.expect==='fail').length;
  if(!fixtures||missed.length) { console.error(`pair handoff: broken fixtures not caught: ${missed.join(', ')||'none recorded'}`); process.exit(1); }
  console.log(`pair handoff: all ${fixtures} broken fixtures caught`);
  process.exit(0);
 }
 const verdicts=judgeAgain(evidence);
 console.log(JSON.stringify({overall:overall(verdicts),verdicts:Object.fromEntries(Object.entries(verdicts).map(([name,judged])=>[name,`${judged.verdict}: ${judged.reason}`]))},null,1));
}
