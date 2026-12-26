// The verdicts of the isolated pair handoff proof (#3502, spec #3498), judged from what a run recorded and nothing else,
// so a run's evidence file can be judged again later (`node scripts/pair-handoff-verdict.mjs <evidence.json>`) and the
// same checks run on fixed fixtures in tests/pair-handoff-verdict.test.mjs, a passing control and a broken
// counterexample for each. A check with no samples, or a sample it cannot read, is inconclusive, never a pass: a health
// answer alone, or missing evidence, proves nothing (#3502).
//
// The served pair's marker (pinned here, as the ticket asks): `<app build id>+<Add-on image id>`, where the app build id
// is the build's own identity, Next's deploymentId (lib/build-identity.mjs, #3525; the build's BUILD_ID before it),
// read from the HTML a visit is served, which names it, and the Add-on image id is the
// running Plan board container's image (`sha256:…`, first 12 hex characters). A page answer names one app build alone;
// an answer that names two, or none it should, is no pair (`mixed` or `unknown`).
//
// The owner and page modes (pinned here too): `owner` is the one process that holds every stateful piece (Turn sockets,
// Screen control, board and Conversation streams, callbacks, the worker's jobs and timers, the Add-on's mail): it is
// generation A's web process, the install's worker and the Add-on, and it never moves during a switch. `page` is the
// presentation a visit is served (HTML, its scripts and stylesheets, the RSC answers and Server Actions of a page): it is
// the only part that may move to generation B, and only when every invariant below passes. A page process runs with
// GTMWORKS_WEB_ROLE=page (lib/web-role.mjs, #3523): it resumes nothing at its start, opens no Engine socket and takes no
// WebSocket. The gateway keeps every API route, stream and socket on the owner, and sends a page part to the build
// that drew the document asking (its identity, Next's deploymentId, in `x-deployment-id` or `?dpl=`; #3525), a
// request naming none to the current page build, and one naming a build no generation serves nowhere (421).

import { separatePlacement } from './pair-placement.mjs';
import { openTurnsPath } from '../lib/open-turns-read.mjs';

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
 // Every sample whose request overlapped the window counts (#3527): one begun before it and answered (or failed, or cut)
 // inside it is that window's, never left out because it started a moment earlier.
 const inside=samples.filter(sample=>sample.at<=window.to&&(typeof sample.end==='number'?sample.end:sample.at)>=window.from).sort((a,b)=>a.at-b.at);
 const gaps=inside.slice(1).map((sample,index)=>sample.at-inside[index].at).sort((a,b)=>a-b);
 const cadence=gaps.length?gaps[Math.floor(gaps.length/2)]:null;
 const answered=inside.filter(sample=>sample.ok).map(sample=>Math.min(window.to,Math.max(window.from,sample.end??sample.at)));
 let longest=0, last=window.from;
 for(const at of answered) { longest=Math.max(longest,at-last); last=at; }
 longest=Math.max(longest,window.to-last);
 // The longest any one request waited for its answer, within the window.
 const longestWait=Math.round(Math.max(0,...inside.filter(sample=>typeof sample.end==='number').map(sample=>Math.min(window.to,/** @type {number} */ (sample.end))-Math.max(window.from,sample.at))));
 return {samples:inside.length,errors:inside.filter(sample=>!sample.ok).length,closed:inside.filter(sample=>sample.closed).length,cadence,longestBlind:Math.round(longest),longestWait};
}

/** How far a probe's measured cadence may stray from the one asked and still count as that cadence (#3652): half as much
 * again. A median gap of 3x (the rule before) let a probe answered one request at a time, at a page's render speed (about
 * 320 ms), pass as sampling every 100 ms. */
export const cadenceSlack=1.5;

/** Continuity of one journey: samples at the expected cadence, none failed, no connection closed, and no blind interval
 * longer than the limit. @param {Sample[]} samples @param {{from:number,to:number}} window @param {{cadence:number,blindLimit:number}} limits */
export function continuity(samples,window,limits) {
 const seen=blindness(samples,window);
 // A failure seen is a failure however few or slow the samples were; only a window that saw none is judged on them.
 if(seen.errors) return fail(`${seen.errors} probe answers failed`,seen);
 if(seen.closed) return fail(`${seen.closed} connections closed`,seen);
 if(seen.samples<3||seen.cadence===null) return unknown('too few samples to judge the window',seen);
 // One request that itself waited longer than the limit is a gap the probe saw, whatever its cadence (#3527): a slow
 // probe makes the window inconclusive only when no request of it waited that long.
 if(seen.longestWait>limits.blindLimit) return fail(`a request waited ${seen.longestWait} ms for its answer, over ${limits.blindLimit} ms`,seen);
 if(seen.cadence>limits.cadence*cadenceSlack) return unknown(`the probe ran every ${seen.cadence} ms, not every ${limits.cadence} ms`,seen);
 if(seen.longestBlind>limits.blindLimit) return fail(`a blind interval of ${seen.longestBlind} ms, over ${limits.blindLimit} ms`,seen);
 return pass(`no error, no closed connection, longest blind interval ${seen.longestBlind} ms`,seen);
}

/** The most requests of one journey in flight at once inside a window: a probe sent one at a time never has two.
 * @param {Sample[]} samples @param {{from:number,to:number}} window */
export function overlapIn(samples,window) {
 const inside=samples.filter(sample=>typeof sample.end==='number'&&sample.at<=window.to&&/** @type {number} */ (sample.end)>=window.from);
 const edges=inside.flatMap(sample=>[[sample.at,1],[/** @type {number} */ (sample.end),-1]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 let open=0, most=0;
 for(const [,step] of edges) { open+=step; most=Math.max(most,open); }
 return most;
}

/** The probe itself sampled its journey at the cadence asked (#3652), in every window named: its median gap between
 * request starts at most `cadenceSlack` times the cadence, whatever each answer took, so a journey whose page takes
 * longer than the cadence to draw is sampled by requests in flight at once, each judged on its own wait (continuity).
 * A probe that waited for each answer before the next ran at the page's render speed: that is a fail of the probe, named
 * with its window. Too few samples in a window is inconclusive.
 * @param {Sample[]} samples @param {{name:string,from:number,to:number}[]} windows @param {{cadence:number}} limits */
export function probedAtCadence(samples,windows,limits) {
 if(!windows.length) return unknown('no window to judge');
 const judged=windows.map(window=>({window:window.name,...blindness(samples,window),overlap:overlapIn(samples,window)}));
 const slow=judged.filter(found=>found.cadence!==null&&found.samples>=3&&found.cadence>limits.cadence*cadenceSlack);
 if(slow.length) return fail(`the probe ran every ${slow[0].cadence} ms in ${slow[0].window}, over ${cadenceSlack} x the ${limits.cadence} ms asked${slow.length>1?` (and ${slow.length-1} more windows)`:''}`,{windows:slow.map(({window,samples:count,cadence,overlap})=>({window,samples:count,cadence,overlap}))});
 const thin=judged.filter(found=>found.samples<3||found.cadence===null);
 if(thin.length) return unknown(`too few samples in ${thin[0].window}`,{windows:thin.map(({window,samples:count})=>({window,samples:count}))});
 const cadences=judged.map(found=>/** @type {number} */ (found.cadence));
 return pass(`every ${limits.cadence} ms or closer in ${judged.length} windows (the slowest ${Math.max(...cadences)} ms), up to ${Math.max(...judged.map(found=>found.overlap))} requests in flight at once`,{slowest:Math.max(...cadences),overlap:Math.max(...judged.map(found=>found.overlap))});
}

/** The longest one request of A alone may wait under the probes and still be a baseline the switch can be judged
 * against (#3652, CAIO on #3652): a probe that loads the host past it measures the host, not the handoff. */
export const baselineLimit=700;

/** A journey's baseline gate (#3652): A alone, before the switch, under the very probes the switch is judged by (the
 * same cadence, the same requests in flight), nothing else asked. Every request answered, and none waiting over
 * `baselineLimit`. A probe whose baseline is not clean has no valid baseline: its continuity windows are judged neither
 * pass nor fail (judgeAgain), and the gate itself fails, so a dirty baseline never lets a run go.
 * @param {Sample[]} samples @param {{from:number,to:number}} window */
export function cleanBaseline(samples,window) {
 const seen=blindness(samples,window);
 if(seen.samples<3) return unknown('too few samples of A alone to judge the baseline',seen);
 if(seen.errors) return fail(`${seen.errors} probe answers failed with A alone`,seen);
 if(seen.longestWait>baselineLimit) return fail(`A alone waited ${seen.longestWait} ms for an answer under the probes, over ${baselineLimit} ms: the probes load the host`,seen);
 return pass(`A alone answered every request within ${seen.longestWait} ms under the probes (at most ${baselineLimit} ms), ${seen.samples} samples`,seen);
}

/** Every visit served one generation only, the one allowed at its time: before the switch's commit A alone, after it the
 * allowed set (B for a new visit, A or B for an old tab's own requests). @param {{at:number,identity:string|null|undefined,assets?:{identity:string|null,status:number|string}[]}[]} visits @param {(at:number)=>string[]} allowed */
export function coherentPairs(visits,allowed,{browserVisits=0}={}) {
 if(!visits.length) return unknown('no visit recorded');
 const wrong=[], unread=[];
 for(const visit of visits) {
  const ok=allowed(visit.at);
  if(!visit.identity||!ok.includes(visit.identity)) { wrong.push({at:visit.at,identity:visit.identity??null,why:'page'}); continue; }
  // A browser's visit (#3527) is judged by what it was served, never by a pathname: its document answered 200, every file
  // it loaded named its own build (`dpl`), arrived whole and with its build's own bytes (`digest` against the build's
  // manifest, `expected`, null for a path its build does not have), none failed before an answer, and its code ran.
  if(typeof visit.status==='number'&&visit.status!==200) { wrong.push({at:visit.at,identity:visit.identity,why:`document ${visit.status}`}); continue; }
  const bad=(visit.assets??[]).filter(asset=>asset.status!==200||(asset.identity&&asset.identity!==visit.identity)
   ||(asset.dplIdentity!==undefined&&asset.dplIdentity!==visit.identity)||asset.expected===null||(typeof asset.expected==='string'&&asset.digest!==asset.expected));
  if(bad.length) { wrong.push({at:visit.at,identity:visit.identity,why:'assets',assets:bad.slice(0,5)}); continue; }
  if(visit.failed?.length) { wrong.push({at:visit.at,identity:visit.identity,why:'requests failed before an answer',failed:visit.failed.slice(0,5)}); continue; }
  if(visit.executed===false) { wrong.push({at:visit.at,identity:visit.identity,why:'its code never ran'}); continue; }
  if(visit.browser&&(!visit.assets?.length||visit.assets.some(asset=>typeof asset.expected!=='string'||asset.dplIdentity===undefined)||typeof visit.status!=='number'||typeof visit.executed!=='boolean'||!Array.isArray(visit.failed))) unread.push({at:visit.at,route:visit.route??null});
 }
 if(wrong.length) return fail(`${wrong.length} of ${visits.length} visits were not one coherent pair`,{wrong:wrong.slice(0,10)});
 if(unread.length) return unknown(`${unread.length} browser visits were not observed whole (document status, files and their bytes, failures, execution)`,{unread});
 // The browser visits a complete run makes (a new tab, a voluntary refresh) must be there and recorded as such.
 const browsed=visits.filter(visit=>visit.browser).length;
 if(browsed<browserVisits) return unknown(`${browsed} browser visits recorded, not ${browserVisits}`);
 return pass(`${visits.length} visits each served one coherent, allowed pair`);
}

/** Every intended effect is in durable storage exactly once: an effect read back zero times is lost, more than once
 * duplicated. @param {{key:string,count:number|null,lines?:ReturnType<typeof strayLines>}[]} effects */
export function exactlyOnce(effects) {
 if(!effects.length) return unknown('no effect recorded');
 const unread=effects.filter(effect=>effect.count===null).map(effect=>effect.key);
 // A lost or duplicated effect read back is a failure, whatever else could not be read; the unread ones are kept.
 const lost=effects.filter(effect=>effect.count===0).map(effect=>effect.key);
 const doubled=effects.filter(effect=>effect.count!==null&&effect.count>1).map(effect=>effect.key);
 if(lost.length||doubled.length) {
  const lines=effects.flatMap(effect=>effect.count===0?effect.lines??[]:[]).slice(0,brokenLinesKept);
  return fail(`${lost.length} lost, ${doubled.length} duplicated`,{lost,doubled,unread,...(lines.length?{lines}:{})});
 }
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
 // A received event the run never caused is a contradiction kept, never filtered away (#3527).
 const unexpected=[...new Set(received.filter(id=>!expected.includes(id)))];
 if(unexpected.length) return fail(`${unexpected.length} live events the run did not cause`,{unexpected});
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

/** A page candidate's start (#3523): with no traffic routed to it, before it is ready, while it warms and on each start
 * again, it makes no effect: no connection to an Engine, the Add-on or the database, no request through the gateway, no
 * database session, no process beside its web server, no Turn resumed. The run's own private signed-in checks are
 * reads it asked for, kept apart (`privateReads`, each in a window of the run's own): a write among them fails too (a
 * database function's call, `CALL`, is how the database API reads, and is kept with the reads).
 * A recorded effect or write fails whatever coverage is missing (#3532): no sample, a start never seen ready (`ready`
 * null, when recorded) or a read that failed (`unread`: the database's sessions, the log, the processes) cannot hide it,
 * and only then is missing coverage inconclusive.
 * @param {{sampled:number,ready?:number|null,unread?:string[],effects:{at:number,what:string,kind:string}[],privateReads?:{at:number,what:string,method:string}[]}} observed */
export function quietStartup(observed) {
 const effects=observed?.effects??[];
 const writes=(observed?.privateReads??[]).filter(read=>!['GET','HEAD','CALL'].includes(read.method));
 if(effects.length) return fail(`${effects.length} start-up effects with no traffic routed to the candidate`,{effects:effects.slice(0,10)});
 if(writes.length) return fail(`${writes.length} private checks wrote`,{writes:writes.slice(0,10)});
 if(!observed?.sampled) return unknown('the candidate\'s start was not sampled');
 if(observed.ready===null) return unknown('the candidate was never seen ready');
 if(observed.unread?.length) return unknown(`${observed.unread.join(', ')} could not be read`,{unread:observed.unread});
 return pass(`no start-up effect in ${observed.sampled} samples; ${(observed.privateReads??[]).length} private reads, all reads`);
}

/** A start's observation from its audit (scripts/check-install-pair-handoff.mjs auditStart) and the gateway's log of the
 * requests the candidate made (`audit.requests`, each with the gateway's own time, `stamp`): one inside a window of the
 * run's own private checks (`windows`, 3 s of grace) is a read it asked for, a write among them failing the check, and so
 * is the container's own health check, which reads one Company id as the public key every few seconds (lib/health.mjs);
 * any other is a start-up effect. A database session is the audit's own effect whenever it happened (#3532). A connection
 * the candidate opened (`audit.connections`, each with when it was first and last seen, `from` and `to`, and when a poll
 * that succeeded first found it gone, `gone`, all wall-clock) is a call of one answer a private check's render made to the
 * Engine (lib/engine/transport.mjs, #3523) only when its whole life lies inside one check's window: opened in it and seen
 * gone within `connectionGraceMs` of its end, the time a client keeps an idle connection of a finished call before closing
 * it (#3591). One to anything but an Engine, one opened outside every check, one still there past that, or one never seen
 * gone (the polls after it failed) is a socket held, or not proved otherwise, and an effect. What the audit could not read, and whether it was seen ready, go on with it.
 * @param {{sampled:number,ready:number|null,unread:string[],effects:{at:number,kind:string,what:string}[],connections?:{at:number,kind:string,what:string,from:number,to:number,gone?:number|null}[],requests:{at:number,kind:string,what:string,method:string,stamp:number}[]}} audit
 * @param {{wallFrom:number,wallTo:number}[]} windows @param {{from:number,to:number}} span */
export function withRequests(audit,windows,{from,to}) {
 const inside=(/** @type {number} */ stamp)=>windows.some(window=>stamp>=window.wallFrom&&stamp<=window.wallTo+3000);
 const healthRead=(/** @type {{what:string}} */ request)=>request.what==='GET /companies';
 const own=audit.requests.filter(request=>request.stamp>=from&&request.stamp<=to);
 const asked=own.filter(request=>inside(request.stamp)||healthRead(request));
 const connections=audit.connections??[];
 const answered=connections.filter(oneAnswer(windows));
 return {sampled:audit.sampled,ready:audit.ready,unread:audit.unread,
  effects:[...audit.effects,...connections.filter(found=>!answered.includes(found)).map(({at,kind,what})=>({at,kind,what})),
   ...own.filter(request=>!asked.includes(request)).map(({at,kind,what})=>({at,kind,what}))],
  privateReads:[...asked.map(({at,what,method})=>({at,what,method})),...answered.map(({at,what})=>({at,what,method:'CALL'}))]};
}

/** How long after a private check's end a connection of a call it made may still be seen (#3591): an idle connection a
 * finished call left in its client's pool is closed within 4 s (Node's fetch), and the audit samples every 250 ms. */
export const connectionGraceMs=5000;
/** A connection of one answer during a private check (#3591): outbound to an Engine (`out <…engine…>:<port>`), first seen
 * inside one check's window and seen gone, by a poll that succeeded, within `connectionGraceMs` of that same window's
 * end. An inbound connection, one to the database or the Add-on, one held past it or one never seen gone is no call's.
 * @param {{wallFrom:number,wallTo:number}[]} windows */
const oneAnswer=windows=>(/** @type {{what:string,from:number,to:number,gone?:number|null}} */ found)=>/^out \S*engine\S*:\d+$/.test(found.what)
 &&Number.isFinite(found.from)&&typeof found.gone==='number'&&Number.isFinite(found.gone)
 &&windows.some(window=>found.from>=window.wallFrom&&found.from<=window.wallTo&&found.gone<=window.wallTo+connectionGraceMs);

/** The signed-in pages the run's private checks must reach on the candidate (#3532), each by its own address. */
export const privatePages=['home','account'];
/** The run's private signed-in checks on a page candidate (#3532): quiet as every start is (`quietStartup`), and each
 * page asked (`privatePages`) reached as the signed-in person on the candidate itself: answered 200 with no redirect,
 * naming the candidate's build (B), carrying its own signed-in marker and no sign-in form. A sign-in page, a redirect
 * to it, a refusal, a failure or another build is a contradiction and fails; a page with no result, or a result that
 * cannot be read, is missing coverage and inconclusive, and never hides a recorded effect.
 * @param {{sampled:number,ready?:number|null,unread?:string[],effects:{at:number,what:string,kind:string}[],privateReads?:{at:number,what:string,method:string}[],pages?:{page:string,status:number|string|null,location?:string|null,build:string|null,signedIn:boolean|null,signInForm:boolean|null}[]}} observed */
export function privateStartup(observed) {
 const quiet=quietStartup(observed);
 if(quiet.verdict==='fail') return quiet;
 const pages=observed?.pages??[];
 const results=privatePages.map(page=>({page,found:pages.filter(found=>found?.page===page)}));
 const wrong=results.flatMap(({page,found})=>found.filter(result=>(typeof result.status==='number'&&result.status!==200)||result.build==='A'||(result.build&&result.build!=='B')
  ||(result.status===200&&(result.signInForm===true||result.signedIn===false))).map(result=>({page,status:result.status,build:result.build??null,signedIn:result.signedIn??null,signInForm:result.signInForm??null,location:result.location??null})));
 if(wrong.length) return fail(`${wrong.length} private signed-in checks did not reach their page signed in on the candidate`,{wrong});
 const doubled=results.filter(({found})=>found.length>1).map(({page})=>page);
 if(doubled.length) return fail(`${doubled.join(', ')} checked more than once`,{doubled});
 if(quiet.verdict!=='pass') return quiet;
 const missing=results.filter(({found})=>found.length!==1||found[0].status!==200||found[0].build!=='B'||found[0].signedIn!==true||found[0].signInForm!==false).map(({page})=>page);
 if(missing.length) return unknown(`${missing.join(', ')} not observed reached signed in on the candidate`,{missing});
 return pass(`${quiet.reason}; ${privatePages.join(' and ')} each reached signed in on the candidate`);
}

/** How one request was routed (#3532), from the gateway's own lines of that one request (matched by its own id, never by
 * a window of time): 1 when every line names its expected destination, 0 when any line names another (a known wrong
 * route fails), null when there is no line or a line names none (`to` null: the gateway's `-`), which a neighbour's
 * right route never makes up for. @param {{to:(string|null)[]|null}[]} lines @param {string} owner @returns {0|1|null} */
export function routedTo(lines,owner) {
 if(!lines.length) return null;
 const to=lines.flatMap(line=>line.to??[null]);
 if(to.some(where=>where!==null&&where!==owner)) return 0;
 return to.includes(null)?null:1;
}

/** How many of the gateway's lines that broke a check its evidence keeps (#5321). */
const brokenLinesKept=10;
/** The lines another than `owner` answered, as the evidence keeps them: the path, the build named and who answered, with no
 * address, cookie or query. A destination the run has no name for is an address, and is not kept.
 * @param {{uri?:string,identity?:string,to:(string|null)[]|null}[]} lines @param {string} owner */
export const strayLines=(lines,owner)=>lines.filter(line=>routedTo([line],owner)===0).slice(0,brokenLinesKept)
 .map(({uri,identity,to})=>({path:uri??null,build:identity||null,answeredBy:(to??[]).map(where=>where!==null&&/^[\d.]+$|:/.test(where)?'another address':where)}));
/** An effect for `exactlyOnce` counted by the gateway's lines (`routedTo`), with the lines that broke it.
 * @param {string} key @param {Parameters<typeof strayLines>[0]} lines @param {string} owner */
export function routedEffect(key,lines,owner) {
 const count=routedTo(lines,owner);
 return {key,count,...(count===0?{lines:strayLines(lines,owner)}:{})};
}

/** Every destination of the lines given, a line that names none (`to` null) kept as null, so `oneOwner` reads it as not
 * observed rather than dropping it (#3532). @param {{to:(string|null)[]|null}[]} lines @returns {(string|null)[]} */
export const destinationsOf=lines=>[...new Set(lines.flatMap(line=>line.to??[null]))];

/** A write a person was told was saved (#3532), counted for `exactlyOnce`: the browser's own answers to the one press
 * (`answers`, each with the gateway's id of its request), the effect stored when it was read back (`stored`), the gateway's
 * lines (`lines`), the process that must have answered (`owner`, or none to leave the route unjudged) and, after a
 * rollback, whether the effect is still there (`kept`). No answer at all (a lost acknowledgement) or only a refusal with
 * nothing stored is no acknowledgement: null; nor does a 200 with nothing read back stored yet prove one (null, as the
 * issue's table has it). A refusal with the effect stored, or an answer routed to another process (stored or not, #3561), is
 * a contradiction: 0. More than one answer is more than one write. One 200 whose
 * request the gateway did not log, or logged with no destination, is null.
 * @param {{answers:{status?:number|string,request?:string|null,notFound?:string|null,error?:string}[],stored:boolean,lines:{request?:string|null,to:(string|null)[]|null}[],owner?:string|null,kept?:boolean}} press
 * @returns {number|null} */
export function acknowledgedWrite({answers,stored,lines,owner=null,kept}) {
 const replies=answers.filter(answer=>typeof answer.status==='number');
 if(!replies.length) return null;
 if(replies.length>1) return replies.length;
 const [reply]=replies;
 if(reply.status!==200||reply.notFound) return stored?0:null;
 // The route is judged before the stored check (#3561): a known wrong route fails even when nothing was read back stored.
 const routed=!owner?1:reply.request?routedTo(lines.filter(line=>line.request===reply.request),owner):null;
 if(routed===0) return 0;
 // A 200 whose body did not arrive whole (the connection cut mid-answer) told the person nothing: no acknowledgement,
 // whatever was stored (#3526). Only an answer the tab saw finish (`complete` true) is one.
 if(reply.complete!==true) return null;
 if(!stored||routed===null) return null;
 return kept===false?0:1;
}

/** A choice the candidate acknowledged before it failed, read back after the route back (#3652). The tab drawn by the
 * candidate may make a later press after the fault, aiming at a third choice (`aimed`, distinct from `acknowledged`
 * and from `before`, the value stored before the acknowledged write). A whole 200 (`complete` true) accepts only the
 * later choice; an unknown outcome (one 200 whose body was not seen whole, and the gateway's line shows it sent exactly
 * once to the candidate) accepts either the acknowledged or the later choice; a 502, 504 or no answer (or more than one
 * answer) accepts only the acknowledged choice. A value from before the acknowledged write, a third value, or a later
 * press whose gateway line names another process is lost. No gateway line, a non-distinct aim, or a choice not read is
 * not observed: null, never a pass.
 * @param {{before:string|null|undefined,acknowledged:string,aimed:string|null|undefined,read:string|null|undefined,later?:{answers?:{status?:number|string,notFound?:string|null,complete?:boolean,request?:string|null}[],lines?:{request?:string|null,to:(string|null)[]|null}[]}|null,owner?:string}} observed
 * @returns {1|0|null} */
export function acknowledgedChoiceKept({before,acknowledged,aimed,read,later=null,owner='candidate'}) {
 if(read===null||read===undefined) return null;
 if(!aimed||aimed===acknowledged||aimed===before) return null;
 if(!later||!Array.isArray(later.answers)||!Array.isArray(later.lines)) return null;
 const route=routedTo(later.lines,owner);
 if(route===null) return null;
 if(route===0) return 0;
 const replies=later.answers.filter(answer=>typeof answer.status==='number');
 if(replies.length!==1) return read===acknowledged?1:0;
 const [reply]=replies;
 if(reply.status!==200||reply.notFound) return read===acknowledged?1:0;
 const sentOnce=later.lines.length===1&&Array.isArray(later.lines[0].to)&&later.lines[0].to.length===1&&later.lines[0].to[0]===owner;
 if(!sentOnce) return 0;
 if(reply.complete===true) return read===aimed?1:0;
 // One 200 whose body was not seen whole: the tab's later press may have stored `aimed` before the candidate drained.
 return read===acknowledged||read===aimed?1:0;
}

/** A page process read the owner during one render (#3561), from the gateway's lines, matched by the render's own id
 * (#3591): the gateway gives each request its id (`X-Pair-Request`), the page process sends it on the owner read that
 * render made (`x-gtmworks-render`, lib/open-turns-read.mjs) and the gateway logs it (`render`). Every line to the owner's
 * open Turns (`openTurnsPath`) carrying `render` answered 200 and was routed to `owner` (routedTo): 1. No such line is 0:
 * what the page drew came from elsewhere (a Routine, the database), not from the owner. Another render's reads, the
 * member-page probe's on the same process in the same moment included, are never counted for it, a success or a failure.
 * A render with no id of its own is not observed: null.
 * @param {{uri:string,status:number,to:(string|null)[]|null,render?:string|null}[]} lines
 * @param {{owner:string,render:string|null}} measured @returns {0|1|null} */
export function ownerReadDuring(lines,{owner,render}) {
 if(!render) return null;
 const reads=lines.filter(line=>line.uri===openTurnsPath&&line.render===render);
 if(!reads.length||reads.some(line=>line.status!==200)) return 0;
 return routedTo(reads,owner);
}

/** The Conversation's live read carried the held Turn itself (#3532): answered 200, with a line other than a beat, a
 * shelf, or an end of nothing that names the held Turn's send key. A shelf, another Turn's line or any other text is not
 * that Turn. @param {{status:number|string,lines:{kind:string,key?:string|null}[]}} read @param {string} key @returns {0|1} */
export function liveReadCarried(read,key) {
 if(read.status!==200) return 0;
 return read.lines.some(line=>line&&typeof line==='object'&&line.key===key&&!['beat','shelf','end:none','end:unreachable','unreadable'].includes(line.kind))?1:0;
}

/** One owner and one effect per synthetic identifier (#3523): each delivery (a Turn's send, a stream, a Screen
 * socket, a queued job, a timer, a callback, a mail) reached exactly one process, the one that owns it, and had its
 * effect exactly once. A second destination is a dual delivery; none, or an effect not read, decides nothing.
 * Each identifier is one row (#3527): two rows of one identifier are one delivery split, judged as a second effect, and a
 * row with no identifier is not observed. An effect counts only when it is exactly one: a negative delta, or none, is no
 * effect. With `expected` (the owner each identifier must have, from scripts/pair-handoff-verdict.mjs, never from the
 * evidence: an exact `id`, or a `prefix` for numbered ones), a row naming another owner, or an identifier with no
 * expected owner, fails, and an exact identifier left out is not observed.
 * @param {{id:string,owner:string,destinations:(string|null)[],effects:number|null}[]} deliveries
 * @param {{id:string,owner:string,prefix?:boolean,min?:number}[]|null} [expected] */
export function oneOwner(deliveries,expected=null) {
 if(!deliveries.length) return unknown('no delivery recorded');
 // An effect is counted only from a whole number read back: a failed read (null, NaN) is not a count.
 const counted=(/** @type {unknown} */ effects)=>Number.isInteger(effects);
 // A destination the gateway did not name (null) is not observed, never dropped: a known wrong one still fails (#3532).
 const known=(/** @type {(string|null)[]} */ destinations)=>(destinations??[]).filter(to=>to!==null);
 const named=(/** @type {unknown} */ id)=>typeof id==='string'&&id.length>0;
 const ids=deliveries.filter(found=>named(found.id)).map(found=>found.id);
 const split=[...new Set(ids.filter((id,index)=>ids.indexOf(id)!==index))];
 const ruleOf=(/** @type {string} */ id)=>expected?.find(rule=>rule.prefix?id.startsWith(rule.id):id===rule.id)??null;
 const misowned=expected?deliveries.filter(found=>named(found.id)&&ruleOf(found.id)?.owner!==found.owner).map(found=>({id:found.id,owner:found.owner,expected:ruleOf(found.id)?.owner??null})):[];
 const wrong=deliveries.filter(found=>known(found.destinations).some(to=>to!==found.owner)||new Set(known(found.destinations)).size>1||(counted(found.effects)&&found.effects!==1));
 if(wrong.length||split.length||misowned.length) return fail(`${wrong.length+split.length+misowned.length} of ${deliveries.length} deliveries did not reach one owner once`,{wrong:wrong.slice(0,10),split,misowned});
 // An exact identifier must be there; numbered ones (a prefix) at least `min` times, so leaving some out is not observed.
 const absent=(expected??[]).filter(rule=>rule.prefix?ids.filter(id=>id.startsWith(rule.id)).length<(rule.min??1):!ids.includes(rule.id)).map(rule=>rule.id);
 const unread=deliveries.filter(found=>!named(found.id)||!found.destinations?.length||found.destinations.includes(null)||!counted(found.effects));
 if(unread.length||absent.length) return unknown(`${unread.length+absent.length} deliveries were not observed`,{unread:unread.map(found=>found.id??null),absent});
 return pass(`${deliveries.length} deliveries each reached their one owner, once`);
}

/** Exclusive Screen control (ADR 0060) across generations against a second claim: one person holds control, the
 * second claim is refused, and the Engine's lease is a person's. Two holders at once, or a second claim granted, is a
 * dual claim. With the whole observation (#3527, `whole` true): the holder's stream established (`handshake`), the same
 * Owner's socket still open through rollback (`ownerClosed` null; a close code there is control lost mid-hold, a
 * disruption, and fails), and each second claim refused because that holder holds it (`refusals`, each `held` by
 * `ownerName`); a refusal for another reason (`failed`, `notAllowed`) proves nothing of the holder and is inconclusive.
 * @param {{holders:string[],secondClaim:'refused'|'granted'|null,lease:string|null,pageProcess?:number|string|null,whole?:boolean,handshake?:boolean|null,ownerClosed?:number|null,ownerName?:string|null,refusals?:{phase:string,refused:string|null,by?:string|null}[]}} control */
export function exclusiveControl(control) {
 if(control.holders.length>1||control.secondClaim==='granted') return fail(`${control.holders.length} holders at once, second claim ${control.secondClaim}`,control);
 // The page process must refuse the Screen's socket (421): one it opened (101, or any other answer) is a second way in.
 if(typeof control.pageProcess==='number'&&control.pageProcess!==421) return fail(`the page process answered the Screen's socket ${control.pageProcess}`,control);
 if(control.whole&&typeof control.ownerClosed==='number') return fail(`the Owner's Screen socket closed (${control.ownerClosed}) while it held control`,control);
 if(control.holders.length!==1||control.secondClaim!=='refused'||control.lease!=='human'||control.pageProcess!==421) return unknown('the Screen\'s control was not observed whole',control);
 if(control.whole) {
  if(control.handshake!==true) return unknown('the holder\'s stream was never established',control);
  if(control.ownerClosed!==null) return unknown('whether the Owner\'s socket stayed open was not read',control);
  const refusals=control.refusals??[];
  if(refusals.length<2||refusals.some(found=>found.refused!=='held'||!control.ownerName||found.by!==control.ownerName)) return unknown('a second claim was not seen refused because the Owner holds control',control);
 }
 return pass('one holder; the second claim was refused; the Engine\'s lease is that person\'s',control);
}

/** Builds are told apart by their own identity (#3525): every build compared, repeat builds of one source included,
 * has one, and no two share it. @param {{name:string,identity:string|null,actions?:number}[]} builds */
export function distinctBuilds(builds) {
 if(builds.length<2) return unknown('fewer than two builds compared');
 const missing=builds.filter(build=>!build.identity);
 if(missing.length) return fail(`${missing.length} builds have no identity`,{missing:missing.map(build=>build.name)});
 const seen=new Map(); const shared=[];
 for(const build of builds) { if(seen.has(build.identity)) shared.push([seen.get(build.identity),build.name]); seen.set(build.identity,build.name); }
 if(shared.length) return fail(`${shared.length} pairs of builds share an identity`,{shared});
 return pass(`${builds.length} builds, each with an identity of its own`);
}

/** No key in any place it must never be (#3525): each place was read, and none holds it. @param {{place:string,found:boolean|null}[]} places */
export function noExposure(places) {
 if(!places.length) return unknown('no place was read');
 const found=places.filter(place=>place.found===true).map(place=>place.place);
 if(found.length) return fail(`the key is in ${found.join(', ')}`,{found});
 const unread=places.filter(place=>typeof place.found!=='boolean').map(place=>place.place);
 if(unread.length) return unknown(`${unread.length} places were not read`,{unread});
 return pass(`${places.length} places read, none holds the key`);
}

/** Fail closed (#3525): a request naming a build no generation serves (an unknown identity, a build retired) is
 * refused (421) by the gateway, never answered by another build. @param {{what:string,status:number|string}[]} requests */
export function refusedRequests(requests) {
 if(!requests.length) return unknown('no request recorded');
 const served=requests.filter(request=>typeof request.status==='number'&&request.status<400);
 if(served.length) return fail(`${served.length} were answered by another build`,{served});
 const other=requests.filter(request=>request.status!==421);
 if(other.length) return unknown(`${other.length} were not refused as misdirected`,{other});
 return pass(`${requests.length} requests refused, none answered by another build`);
}

// ---- A candidate that fails (#3526) ----------------------------------------------------------------------------------
// The four ways a candidate fails, and the five places in a switch where it is made to: each case is one of each.
// `slow` the candidate stops answering (paused: it takes connections and never replies); `unready` it is told to stop
// (SIGTERM: it closes what it holds and its health fails); `mismatched` another build of the install's own source
// takes the candidate's name, so the reference the switch validated names something else; `dead` it is killed
// (SIGKILL: its address drops every packet).
export const failureKinds=['slow','unready','mismatched','dead'];
export const failureBoundaries=['before routing','between validation and commit','during commit','immediately after commit','after an acknowledged write'];
/** Every case of the matrix, by the name its observations carry: `<kind> candidate, <boundary>`. */
export const failureCases=failureKinds.flatMap(kind=>failureBoundaries.map(boundary=>`${kind} candidate, ${boundary}`));
/** The cases whose failover the marked reads sent around the fault must witness (#3619, #3652): a candidate that stops
 * answering (slow, unready, dead) once the routing to it is in effect. */
export const witnessedCases=failureCases.filter(label=>!label.startsWith('mismatched')&&/, (during commit|immediately after commit|after an acknowledged write)$/.test(label));
/** The cases with a write in flight on the candidate at the fault: the slow candidate's past the commit's reload. */
export const heldCases=['slow candidate, immediately after commit','slow candidate, after an acknowledged write'];
/** The longest a failed candidate may serve before the install is routed back to verified A, confirmed: from the fault
 * to the route back's confirmation (ms). */
export const recoveryLimit=5000;
/** Where each boundary's fault must land against the routing's own commit. */
const landsAt={'before routing':'before validation','between validation and commit':'between validation and commit','during commit':'during commit','immediately after commit':'after commit','after an acknowledged write':'after commit'};

/** Where a fault actually fell (#3526), from the times the run recorded on its monotonic clock: the fault's `at` (the
 * moment the fault was in effect), the gate's validation (`validated.at`) and the routing to the candidate (`commit`,
 * from the gateway file's write to its reload's end, `reloaded`), never from what the run meant to do. A fault before
 * the validation is `before validation`, after it and before the commit's start `between validation and commit`,
 * inside the write and reload `during commit`, after the reload `after commit`; null when the fault was not recorded.
 * @param {{fault?:{at:number|null}|null,validated?:{at:number}|null,commit?:{from:number,reloaded:number}|null}} record */
export function faultBoundary({fault,validated,commit}) {
 const at=fault?.at;
 if(typeof at!=='number') return null;
 if(commit&&at>=commit.from) return at<=commit.reloaded?'during commit':'after commit';
 return validated&&at>validated.at?'between validation and commit':'before validation';
}

/** One failed candidate's routing (#3526). Before the commit the old service is untouched: the gate (or its second look
 * just before the commit) refuses the candidate, nothing is routed and no request reaches it. From the commit on the
 * failure is detected and the install routed back to verified A by itself: three fresh visits served by A, the Plan
 * board gate answering through the owner with the Member's own Role and the denied board still refused. Throughout,
 * every fresh visit is served a pair verified at its time (A always; B only between the commit and the route back) and
 * the Add-on is the pinned one. The route back is confirmed within `recoveryLimit` of the fault. A case is exercised
 * only with work in flight through it (`held`: at least one Turn working through the whole case and the board stream
 * open, each Turn read open from the owner at the case's start and end, and a Conversation live read open from before
 * the case's start to after its end), with the routing to the candidate seen in use
 * (`candidateTried`, requests the gateway sent it between the commit and the route back), a candidate that stops
 * answering seen failed over (`fellBack`, a request tried on it and answered by A), both Add-on identities observed,
 * and, after an acknowledged write, with the candidate seen serving visits before it failed. A recorded contradiction fails; a fault that did not land where its case puts it, or a part not observed, is
 * inconclusive.
 * @param {{boundary:string,fault?:{at:number|null}|null,validated?:{at:number,passed:boolean}|null,revalidated?:{at:number,passed:boolean}|null,
 *  commit?:{from:number,reloaded:number,to:number,effective?:number|null}|null,candidateLines?:number|null,
 *  recovery?:{detected:number|null,routed:{from:number,to:number}|null,confirmed:boolean|null,addon:{status:number|string,role?:string|null}|null,denied:number|string|null}|null,
 *  visits?:{at:number,identity:string|null}[],addon?:{running:string|null,pinned:string|null},held?:{turns:number,boardStream:boolean,conversationStream?:boolean}|null,candidateTried?:number|null,
 *  kind?:string,fellBack?:number|null}} record */
export function failedCandidate(record) {
 const landed=faultBoundary(record);
 const {commit=null,recovery=null}=record;
 const served=commit?{from:commit.from,to:recovery?.routed?.to??Infinity}:null;
 const unverified=(record.visits??[]).filter(visit=>visit.identity!=='A'&&!(visit.identity==='B'&&served&&visit.at>=served.from&&visit.at<=served.to));
 if(unverified.length) return fail(`${unverified.length} visits were served a pair not verified at their time`,{unverified:unverified.slice(0,10)});
 if(record.addon&&record.addon.running&&record.addon.pinned&&record.addon.running!==record.addon.pinned) return fail('the Plan board Add-on was not the pinned one',{addon:record.addon});
 if(landed==='before validation'&&record.validated?.passed) return fail('the gate passed a candidate that had already failed');
 if(landed==='between validation and commit'&&record.revalidated?.passed) return fail('the look before the commit passed a candidate that had failed after the gate');
 if(!commit&&typeof record.candidateLines==='number'&&record.candidateLines>0) return fail(`${record.candidateLines} requests reached a candidate that was never routed`);
 if(commit) {
  // A fault during the commit lands once the commit has taken effect (#3652's follow-up): the gateway's new workers serving the
  // candidate (`commit.effective`) and the commit not yet acknowledged. One that lands before it never meets the
  // routing to the candidate, so the commit it is meant to test is not tested.
  if(record.boundary==='during commit'&&typeof commit.effective==='number'&&typeof record.fault?.at==='number'&&record.fault.at<commit.effective)
   return fail(`the fault landed ${Math.round(commit.effective-record.fault.at)} ms before the commit took effect, so the commit was not tested`,{effective:commit.effective,fault:record.fault.at});
  if(!recovery?.routed) return fail('routed to the failed candidate and never routed back');
  if(recovery.confirmed===false) return fail('routed back, but A was not seen serving new visits');
  if(typeof recovery.addon?.status==='number'&&recovery.addon.status!==200) return fail(`the Plan board gate answered ${recovery.addon.status} after the route back`);
  if(recovery.denied===200) return fail('the denied board was read after the route back');
  const took=typeof record.fault?.at==='number'&&recovery.routed?.to?recovery.routed.to-record.fault.at:null;
  if(took!==null&&recovery.confirmed===true&&took>recoveryLimit) return fail(`routed back ${Math.round(took)} ms after the fault, over ${recoveryLimit} ms`);
  // A marked read tried on the failed candidate and left unanswered by A is per-request failover seen failing (#3652).
  if(record.kind!=='mismatched'&&record.witness?.outcome==='not answered by A') return fail('a marked read after the fault was tried on the failed candidate and not answered by A',{witness:record.witness});
 }
 if(!landed) return unknown('the fault was not recorded');
 const intended=landsAt[record.boundary];
 if(landed!==intended) return unknown(`the fault landed ${landed}, not ${intended}`,{landed});
 if(!record.visits?.length) return unknown('no visit was observed in the case');
 // The pair is judged only from both Add-on identities observed: the one running and the pinned one (#3526).
 if(!record.addon?.running||!record.addon?.pinned) return unknown('the Add-on\'s running and pinned identities were not both observed',{addon:record.addon??null});
 if(!record.held||record.held.turns<1||!record.held.boardStream||record.held.conversationStream!==true) return unknown('no Turn, board stream or Conversation stream was in flight through the whole case',{held:record.held??null});
 // The routing to the candidate must be seen in use, not taken from the reload's exit (nginx switches its workers
 // after it): at least one request the gateway sent to the candidate between the commit and the route back.
 if(commit&&!(typeof record.candidateTried==='number'&&record.candidateTried>0)) return unknown('no request was seen sent to the candidate while it was routed',{candidateTried:record.candidateTried??null});
 // A candidate that stops answering (slow, unready, dead) must be seen failed over (#3619): a marked read sent as the
 // fault was asked (`witness`, failoverWitness, #3652) whose own gateway line tried the candidate and was then answered
 // by A. A dead candidate is marked down within about 100 ms, so no other request is relied on to land in that window;
 // the requests that did (`fellBack`) only support it. Marked reads sent straight to A, the candidate already marked
 // down, witnessed nothing. A mismatched candidate keeps answering at its address, so it has none to show.
 if(commit&&record.kind!=='mismatched') {
  const witness=record.witness??null;
  if(witness?.outcome==='straight to A') return unknown('the marked reads around the fault went straight to A: the candidate was already marked down, so no failover was witnessed',{witness,fellBack:record.fellBack??null});
  if(witness?.outcome!=='fell back') return unknown('no marked read around the fault was seen tried on the failed candidate and answered by A',{witness,fellBack:record.fellBack??null});
 }
 // A candidate that fails after it acknowledged a write must have served first: with no visit B served between the
 // commit and the fault, only the failover to A was exercised, never the candidate's own failure.
 if(record.boundary==='after an acknowledged write'&&commit&&!(record.visits??[]).some(visit=>visit.identity==='B'&&visit.at>=commit.reloaded&&visit.at<=/** @type {number} */ (record.fault?.at)))
  return unknown('the candidate served no visit between the commit and its failure');
 if(!commit) {
  if(record.validated?.passed!==false&&record.revalidated?.passed!==false) return unknown('nothing was routed, and no refusal was recorded');
  if(typeof record.candidateLines!=='number') return unknown('the gateway\'s log of the case was not read');
  return pass(`old service intact: the candidate refused ${record.revalidated?'just before the commit':'by the gate'}, nothing routed to it`,{landed});
 }
 if(recovery?.confirmed!==true||recovery.addon?.status!==200||recovery.addon.role===null||![401,403,404].includes(/** @type {number} */ (recovery.denied))) return unknown('the route back was not observed whole',{recovery});
 const after=typeof recovery.detected==='number'&&typeof record.fault?.at==='number'?Math.round(recovery.detected-record.fault.at):null;
 return pass(`routed back to verified A ${after??'?'} ms after the fault, the Plan board gate answering through the owner`,{landed,detectedAfter:after,routedBack:recovery.routed?Math.round(recovery.routed.to-recovery.routed.from):null});
}

/** The marked reads sent around a fault, with no build named (#3619, #3652), each judged by its own gateway line. A line
 * counts when it began inside the case's window: `after` the fault was begun (its injection asked, on the gateway's wall
 * clock), `before` the route back began. Each such line is `fell back` when it tried the candidate, then A (`web`), which
 * answered 200; `answered by the candidate` when the candidate alone answered it 200 (it came before the fault took
 * effect, or while an unready candidate still drained); `straight to A` when it never tried the candidate (nginx had
 * already marked it down, or an old worker still routed to A); `not answered by A` when it tried the candidate and no
 * 200 came from A after it. The reads are sent every few ms from the moment the fault is asked until just after it took
 * effect (#3652), so one of them reaches the gateway before any request has marked the candidate down; one sent after the
 * fault was answered came too late (#3527: five cases saw only that). A page left unanswered is never hidden by another
 * that fell back: `not answered by A` is the outcome whenever one line was. Otherwise `fell back` when one line was,
 * then `straight to A`, then `answered by the candidate`; `outside the window` when no line began inside it, `not seen`
 * with no line at all. Only `fell back` witnesses a failover; `not answered by A` is a failover seen failing. A line may
 * end after the route back: the worker that took it keeps its routing. `reads` counts the lines in the window by outcome.
 * @param {{start?:number|null,at?:number,status?:number|string,to?:(string|null)[]|null}[]} lines @param {{after:number,before:number}} window */
export function failoverWitness(lines,{after,before}) {
 if(!lines.length) return {outcome:'not seen',lines:0};
 /** @param {{start?:number|null,status?:number|string,to?:(string|null)[]|null}} line */
 const outcomeOf=line=>{
  const to=line.to??[], candidate=to.indexOf('candidate');
  if(typeof line.start!=='number'||line.start<after||line.start>before) return 'outside the window';
  if(candidate===-1) return to.length&&to.every(destination=>destination==='web')?'straight to A':'not answered by A';
  if(to.length===1&&line.status===200) return 'answered by the candidate';
  return line.status===200&&to.lastIndexOf('web')>candidate?'fell back':'not answered by A';
 };
 const judged=lines.map(line=>({line,outcome:outcomeOf(line)}));
 /** @type {Record<string,number>} */ const reads={};
 for(const {outcome} of judged) reads[outcome]=(reads[outcome]??0)+1;
 const order=['not answered by A','fell back','straight to A','answered by the candidate','outside the window'];
 const outcome=/** @type {string} */ (order.find(found=>reads[found]));
 const deciding=judged.find(found=>found.outcome===outcome)?.line;
 return {outcome,lines:lines.length,reads,to:deciding?.to??[],status:deciding?.status??null,...(outcome==='outside the window'?{start:deciding?.start??null}:{})};
}

/** The work in flight when a candidate failed (#3526), each request matched with its own gateway lines: `to`, the
 * destinations nginx tried in order, and `sent`, the bytes it sent each (`$upstream_bytes_sent`). A read (GET or HEAD)
 * must be answered 200: nginx may try it again on A. A write is never sent twice: bytes sent on two of its attempts
 * are a blind resend, whatever came of it; an attempt that sent nothing (a destination it never reached) went nowhere,
 * and the write may go on. An attempt whose bytes are unknown could be either: when it could make a second sending, the
 * write is not observed whole. A write acknowledged (2xx) must be stored once; one refused or failed must not be stored twice, and
 * stored once it is an unknown state left whole, never resent. A request with no gateway line, or a write's effect not
 * read, is not observed. A write marked `reaches` (the candidate a held write must have been sent) proves nothing unless
 * its first attempt went there and carried bytes. A write marked `build` (the candidate a B-era tab's Server Action
 * names) fails when any other destination was sent its bytes. One with `effect: 'none'` (a page posted to, which stores
 * nothing) is judged by where its bytes went alone; whether it was in flight at the fault is inFlightAtFault's.
 * @param {{what:string,method:string,status:number|string|null,to:(string|null)[]|null,sent?:(number|null)[]|null,stored?:number|null,reaches?:string,build?:string,effect?:'none'}[]} requests */
export function inFlight(requests) {
 if(!requests.length) return unknown('no request was in flight');
 const wrong=[], unread=[];
 for(const asked of requests) {
  const reading=['GET','HEAD'].includes(asked.method);
  if(reading) { if(asked.status!==200) wrong.push({what:asked.what,why:`answered ${asked.status}`}); else if(!asked.to?.length||asked.to.includes(null)) unread.push(asked.what); continue; }
  const tried=asked.to??[];
  const bytes=tried.map((_,index)=>asked.sent?.[index]);
  const sentTo=bytes.filter(count=>typeof count==='number'&&count>0).length;
  const unsure=bytes.filter(count=>typeof count!=='number').length;
  if(sentTo>=2) { wrong.push({what:asked.what,why:`sent ${sentTo} times`,to:tried,sent:bytes}); continue; }
  if(tried.length>1&&sentTo+unsure>=2) unread.push(asked.what);
  // A write naming its build (`build`, the candidate) is answered by that build or by nobody: bytes sent anywhere else is
  // a write answered off its own build, a mixed pair (#3526).
  if(asked.build&&tried.some((to,index)=>to!==asked.build&&typeof bytes[index]==='number'&&bytes[index]>0)) { wrong.push({what:asked.what,why:`answered off its build ${asked.build}`,to:tried}); continue; }
  // ... and a destination other than its build whose bytes are unknown may have been sent it: not observed whole.
  if(asked.build&&tried.some((to,index)=>to!==asked.build&&typeof bytes[index]!=='number')) unread.push(asked.what);
  if(asked.reaches&&!(tried[0]===asked.reaches&&typeof bytes[0]==='number'&&bytes[0]>0)&&!unread.includes(asked.what)) unread.push(asked.what);
  // A write with no durable effect (`effect: 'none'`, a page posted to) is judged by where its bytes went alone.
  if(asked.effect==='none') { if((!tried.length||tried.includes(null)||(asked.sent&&asked.sent.length!==tried.length))&&!unread.includes(asked.what)) unread.push(asked.what); continue; }
  const acknowledged=typeof asked.status==='number'&&asked.status>=200&&asked.status<300;
  if(typeof asked.stored==='number'&&asked.stored>1) { wrong.push({what:asked.what,why:`stored ${asked.stored} times`}); continue; }
  if(acknowledged&&asked.stored===0) { wrong.push({what:asked.what,why:'acknowledged and not stored'}); continue; }
  if((!tried.length||tried.includes(null)||(asked.sent&&asked.sent.length!==tried.length)||asked.stored===null||asked.stored===undefined)&&!unread.includes(asked.what)) unread.push(asked.what);
 }
 if(wrong.length) return fail(`${wrong.length} of ${requests.length} requests in flight were interrupted, resent or lost`,{wrong});
 if(unread.length) return unknown(`${unread.length} requests in flight were not observed whole`,{unread});
 return pass(`${requests.length} requests in flight: every read answered, no write resent or lost`);
}

/** A write in flight on the candidate when it failed (#3526): passes only when its bytes are seen reaching the
 * candidate before the fault (`sentBeforeFault` true). The gateway's log gives a request's start and its total bytes,
 * not when they left, so that overlap is not observed here: inconclusive, never a pass, kept apart from whether the
 * write was resent (inFlight). One whose bytes left after the fault was not in flight at it: inconclusive too.
 * From #3527 the candidate's own sockets are sampled (`sockets`), from a watcher in its network namespace that keeps
 * running while it is paused, with the bytes TCP received on each (`heldConnection`): the write was in flight at the
 * fault when one of the gateway's connections had received its first part before the fault and received the rest after
 * it, while open. One whose bytes all arrived after the fault was not in flight at it, which fails, since the case did
 * not exercise a write in flight. No such connection, or no byte counts, is not observed.
 * From #3694 the run sends the write again while its first part has not reached the candidate before the fault
 * (scripts/pair-held-write.mjs): a write that never did in its tries (`arranged` false) went where the gateway's routing
 * sent it, so the case was not arranged, and it is not observed.
 * @param {{began?:boolean|null,arranged?:boolean|null,tries?:number|null,sentBeforeFault?:boolean|null,sockets?:{faultAt:number,firstPart:number,secondPart:number,requestLine?:number,growthAtMost?:number|null,gateway?:string|string[]|null,samples:{at:number,connections:{peer:string,rx?:number,received?:number|null}[]}[]}|null}|null} observed */
export function inFlightAtFault(observed) {
 if(!observed) return unknown('no write was in flight at the fault');
 if(observed.arranged===false) return unknown(`its first part never reached the candidate before the fault in ${observed.tries??'its'} tries: the case was not arranged`);
 const seen=observed.sockets?heldConnection(observed.sockets):null;
 const sent=observed.sockets?seen?.sentBeforeFault??null:observed.sentBeforeFault;
 if(sent===true) return pass('its connection had received the first part of it before the fault and the rest after it',{connection:seen});
 if(sent===false) return fail('its bytes left after the fault: no write was in flight on the candidate at it',{connection:seen});
 return unknown('when its bytes reached the candidate is not observed',{began:observed.began??null,connection:seen});
}

/** The write's own connection among the candidate's sampled sockets (#3527), by the bytes TCP received on each
 * (`received`): one of the gateway's connections (`gateway`, its addresses) that received at least `secondPart` more
 * bytes after the fault than before it (at most `growthAtMost`, so another write's larger body is never taken for it),
 * and at least the write's whole length by then (`firstPart`, `secondPart` and its `requestLine`, #3694), so a smaller
 * request (a signed-in probe's GET of a few kB, first seen after the fault) is never taken for it either.
 * It was sent before the fault (`sentBeforeFault` true) when that connection had already received at least `firstPart`
 * bytes in a sample before the fault; false when every such connection received its bytes only after the fault (a
 * `firstPart` of 0 asks only that); null when none is seen, or the samples hold no byte counts.
 * @param {{faultAt:number,firstPart:number,secondPart:number,requestLine?:number,growthAtMost?:number|null,gateway?:string|string[]|null,samples:{at:number,connections:{peer:string,rx?:number,received?:number|null}[]}[]}} sockets */
export function heldConnection({faultAt,firstPart,secondPart,requestLine=0,growthAtMost=null,gateway=null,samples}) {
 const gateways=[gateway??[]].flat().filter(Boolean);
 if(!gateways.length||!(secondPart>0)||typeof firstPart!=='number') return {peer:null,sentBeforeFault:null,why:'no gateway address or no bytes expected'};
 /** @type {Map<string,{before:number|null,after:number|null}>} */
 const peers=new Map();
 for(const sample of samples??[]) for(const found of sample.connections??[]) {
  if(!gateways.some(address=>String(found.peer).startsWith(`${address}:`))||typeof found.received!=='number') continue;
  const seen=peers.get(found.peer)??{before:null,after:null};
  if(sample.at<faultAt) seen.before=Math.max(seen.before??0,found.received); else seen.after=Math.max(seen.after??0,found.received);
  peers.set(found.peer,seen);
 }
 const whole=firstPart+secondPart+(Number(requestLine)||0);
 const grew=[...peers].filter(([,seen])=>seen.after!==null&&seen.after>=whole&&seen.after-(seen.before??0)>=secondPart&&(typeof growthAtMost!=='number'||seen.after-(seen.before??0)<=growthAtMost));
 const before=grew.find(([,seen])=>firstPart>0&&seen.before!==null&&seen.before>=firstPart);
 if(before) return {peer:before[0],...before[1],sentBeforeFault:true};
 if(grew.length) return {peer:grew[0][0],...grew[0][1],sentBeforeFault:false};
 return {peer:null,sentBeforeFault:null,peers:peers.size};
}

// ---- The integrated replay's stricter checks (#3527) ------------------------------------------------------------------
/** The Plan board's composer in a real browser, its first answer cut (#3613, #3527): the first comment sent twice under
 * one key (the cut attempt, then one more), stored once under that key on the expected card by the expected person,
 * drawn once as that stored comment, the box let go, no error thrown in the page and no failure shown; then a second
 * comment, answered whole, sent once, stored once and drawn once. A third send, a second row, a box held or an error
 * fails; what was not seen is inconclusive.
 * @param {{attempts:{request:string,body:string,cut:boolean}[],errors:string[],error?:string|null,drawnBy?:string|null,first:{words:string,cleared:boolean|null,drawn:number|null,drawnId:string|null,persisted:{id:string,card:string,author:string,key:string|null}[]|null,saveFailed?:number|null},second:{words:string,cleared:boolean|null,drawn:number|null,drawnId:string|null,persisted:{id:string,card:string,author:string,key:string|null}[]|null},expected:{card:string,author:string}}} observed */
export function composerUsable({attempts,errors,error=null,first,second,expected}) {
 const wrong=[], unread=[];
 if(errors?.length) wrong.push(`${errors.length} errors thrown in the page`);
 const firsts=(attempts??[]).filter(found=>found.body===first?.words), seconds=(attempts??[]).filter(found=>found.body===second?.words);
 if(firsts.length>2) wrong.push(`the first comment sent ${firsts.length} times`);
 if(firsts.length===2&&firsts[0].request!==firsts[1].request) wrong.push('the retry sent another key');
 if(firsts.length&&!firsts[0].cut) unread.push('the first answer was not cut');
 if(seconds.length>1) wrong.push(`the second comment sent ${seconds.length} times`);
 for(const [what,one,sent,retried] of /** @type {[string,any,any[],boolean][]} */ ([['first',first,firsts,true],['second',second,seconds,false]])) {
  if(!one) { unread.push(what); continue; }
  if(Array.isArray(one.persisted)&&one.persisted.length!==1) { wrong.push(`the ${what} comment stored ${one.persisted.length} times`); continue; }
  const [kept]=one.persisted??[];
  if(kept&&(kept.card!==expected.card||kept.author!==expected.author||(sent[0]&&kept.key!==sent[0].request))) wrong.push(`the ${what} comment stored on another card, by another person or under another key`);
  if(typeof one.drawn==='number'&&one.drawn!==1) wrong.push(`the ${what} comment drawn ${one.drawn} times`);
  if(kept&&one.drawnId&&one.drawnId!==kept.id) wrong.push(`the ${what} comment drawn is not the one stored`);
  if(one.cleared===false) wrong.push(`the box held after the ${what} comment`);
  if(!kept||one.drawn!==1||!one.drawnId||one.cleared!==true||sent.length!==(retried?2:1)) unread.push(`the ${what} comment`);
 }
 if(typeof first?.saveFailed==='number'&&first.saveFailed>0) wrong.push('a failure was shown for a saved comment');
 if(wrong.length) return fail(wrong.join('; '),{error});
 if(error||unread.length||typeof first?.saveFailed!=='number') return unknown(`not observed whole: ${[...unread,...(error?[error]:[])].join(', ')||'whether a failure was shown'}`);
 return pass('the cut comment sent once more under its key, saved and drawn once, the box let go; the next one saved and drawn once');
}

// Each judges the raw observations it is given, so the evidence can be judged again: the answers a person's tab saw, and
// what the install's own tables held when read, never a count the run worked out.

/** Two writes of one card's description, opened from the same text and sent at once through A and B (#3527): exactly one
 * acknowledged (200), the other refused as a conflict (409), and the acknowledged text the one both durable reads hold.
 * Two acknowledged is a write overwritten unseen; none acknowledged leaves no winner; any other answer, or a read that
 * holds another text, fails; a read that was not made is not observed.
 * @param {{sides:{side:string,status:number|string|null,text:string}[],reads:(string|null|undefined)[]}} observed */
export function competingWrites({sides,reads}) {
 if((sides??[]).length!==2) return unknown('the two competing writes were not both recorded');
 const other=sides.filter(found=>found.status!==200&&found.status!==409);
 if(other.some(found=>typeof found.status==='number')) return fail(`a competing write was answered ${other.map(found=>found.status).join(', ')}`,{sides});
 if(other.length) return unknown('a competing write\'s answer was not seen',{sides});
 const winners=sides.filter(found=>found.status===200);
 if(winners.length!==1) return fail(`${winners.length} of the two competing writes acknowledged`,{sides,reads});
 const [winner]=winners;
 const wrongReads=(reads??[]).filter(text=>typeof text==='string'&&text!==winner.text);
 if(wrongReads.length) return fail('a durable read holds another text than the acknowledged one',{sides,reads});
 if((reads??[]).length<2||reads.some(text=>typeof text!=='string')) return unknown('both durable reads were not made',{sides,reads});
 return pass(`write through ${winner.side} acknowledged and kept on both reads; the other refused as a conflict`,{sides});
}

/** A comment whose answer was lost, sent again with its request key (#3522, #3527), judged from the install's own rows: the
 * retry answered whole with a comment (`retry`: its status and the id its body names), exactly one comment of those words
 * on the card (`persisted`, each with its card, author and request key), that comment the one the retry named, written by
 * the expected person on the expected card under the expected key, and one `comment.added` history entry for it (`added`,
 * and `frames`, the board stream's entries for it, when read). A retry refused or failed while the comment was stored
 * fails: the person was told it failed.
 * @param {{retry:{status:number|string|null,id?:string|null,complete?:boolean|null},persisted:{id:string,card:string,author:string,key:string|null}[]|null,added:number|null,frames?:number|null,expected:{card:string,author:string,key:string}}} observed */
export function retriedOnce({retry,persisted,added,frames=null,expected}) {
 if(persisted&&persisted.length===0) return fail('the comment was lost');
 if(persisted&&persisted.length>1) return fail(`the comment was stored ${persisted.length} times`,{ids:persisted.map(found=>found.id)});
 if(typeof retry?.status==='number'&&retry.status!==201&&retry.status!==200) return fail(`the retry was answered ${retry.status}`,{retry});
 const [kept]=persisted??[];
 if(kept&&(kept.card!==expected.card||kept.author!==expected.author||kept.key!==expected.key)) return fail('the stored comment is not the one sent: another card, author or key',{kept,expected});
 if(kept&&retry?.id&&retry.id!==kept.id) return fail('the retry named another comment than the one stored',{retry,kept:kept.id});
 if(typeof added==='number'&&added!==1) return fail(`${added} history entries for the comment`);
 if(typeof frames==='number'&&frames!==1) return fail(`the board stream carried the comment ${frames} times`);
 if(!kept||typeof retry?.status!=='number'||!retry.id||retry.complete!==true||typeof added!=='number'||typeof frames!=='number') return unknown('the retry\'s answer, the stored comment, its history or its stream was not observed whole',{retry,persisted,added,frames});
 return pass('one comment, the one the retry named, with one history entry and one stream entry');
}

/** Each move the run made (#3527), anchored to what it meant before anything is read back: its person, card, list and
 * position, and the history rows that appeared for that card while it was made (`recorded`). Exactly one such row, with
 * those values, and that same row read back after the rollback (`persisted`, the card's moves then) with no second row of
 * the same move. A move not acknowledged (no 200) decides nothing.
 * With `required` (the moves a run must make, by label and position, fixed in this file), a move left out, or made to
 * another position, is not the run's move: left out is not observed, moved elsewhere fails.
 * @param {{intended:{label:string,actor:string,card:string,list:string,position:number,status:number|string|null,recorded:{id:string,actor:string,card:string,list:string,position:number}[]|null}[],persisted:{id:string,actor:string,card:string,list:string,position:number}[]|null}} observed
 * @param {{label:string,position:number}[]|null} [required] */
export function movesKept({intended,persisted},required=null) {
 if(!intended?.length) return unknown('no move recorded');
 const misplaced=(required??[]).filter(rule=>intended.some(move=>move.label===rule.label&&Number(move.position)!==rule.position)).map(rule=>rule.label);
 if(misplaced.length) return fail(`${misplaced.join(', ')} not made where the run makes it`);
 const left=(required??[]).filter(rule=>intended.filter(move=>move.label===rule.label).length!==1).map(rule=>rule.label);
 if(left.length) return unknown(`${left.join(', ')} not recorded once`,{left});
 // Rows recorded for one move are never another's: the ids, in the order the moves were made, rise.
 const ids=intended.flatMap(move=>(move.recorded??[]).map(row=>Number(row.id)));
 if(ids.some((id,index)=>index>0&&id<=ids[index-1])) return fail('the moves\' rows are not in the order they were made');
 const same=(/** @type {any} */ row,/** @type {any} */ move)=>row.actor===move.actor&&row.card===move.card&&row.list===move.list&&Number(row.position)===Number(move.position);
 const wrong=[], unread=[];
 for(const move of intended) {
  if(move.status!==200) { unread.push(move.label); continue; }
  if(!move.recorded) { unread.push(move.label); continue; }
  const ours=move.recorded.filter(row=>same(row,move));
  if(ours.length!==1||move.recorded.length!==1) { wrong.push({move:move.label,why:`${move.recorded.length} history rows while it was made, ${ours.length} of them this move`}); continue; }
  if(!persisted) { unread.push(move.label); continue; }
  const kept=persisted.filter(row=>row.id===ours[0].id);
  if(kept.length!==1||!same(kept[0],move)) { wrong.push({move:move.label,why:'its row is not read back after the rollback as it was made'}); continue; }
  const again=persisted.filter(row=>row.id!==ours[0].id&&same(row,move));
  if(again.length) wrong.push({move:move.label,why:`${again.length} more rows of the same move`});
 }
 if(wrong.length) return fail(`${wrong.length} of ${intended.length} moves were not kept once as made`,{wrong});
 if(unread.length) return unknown(`${unread.length} moves were not observed`,{unread});
 return pass(`${intended.length} moves each kept once on their card and list, after the rollback`);
}

/** Files a tab fetched as its own lazy loader does (#3525, #3527), judged by their bytes: each answered 200 with the bytes
 * its build's manifest holds for that path (`expected`, the digest read from the build itself; null when its build has no
 * such path), never by status alone. With `module`, a deferred module of the build loaded into the tab's retained
 * document must have run there (`executed`). @param {{file:string,status:number|string,digest?:string|null,expected?:string|null}[]} files
 * @param {{executed:boolean|null,file?:string|null}|null} [module] */
export function servedBytes(files,module=null) {
 if(!files?.length) return unknown('no file was fetched');
 const wrong=files.filter(found=>(typeof found.status==='number'&&found.status!==200)||found.expected===null||(typeof found.expected==='string'&&typeof found.digest==='string'&&found.digest!==found.expected));
 if(wrong.length) return fail(`${wrong.length} of ${files.length} files were not their build's own bytes`,{wrong:wrong.slice(0,10)});
 if(module&&module.executed===false) return fail('the deferred module did not run in the tab\'s document',{module});
 const unread=files.filter(found=>found.status!==200||typeof found.expected!=='string'||typeof found.digest!=='string');
 if(unread.length) return unknown(`${unread.length} files were not read whole`,{unread:unread.slice(0,10)});
 if(module&&module.executed!==true) return unknown('whether the deferred module ran was not observed',{module});
 return pass(`${files.length} files each their build's own bytes${module?', and its deferred module ran':''}`);
}

/** The fixed reference of a page read several times in a row (#3760): the first two reads in a row that agree, by their
 * bytes (`digests`) or, for a page carrying per-request values of a fixed length, by their length (`sizes`). Its digest
 * is null unless that pair's bytes agree, its size null unless their lengths do; both null when no two in a row agree.
 * @param {(string|null)[]|undefined} digests @param {(number|null)[]|undefined} sizes
 * @returns {{digest:string|null,size:number|null}} */
export function fixedReference(digests=[],sizes=[]) {
 for(let at=0;at+1<Math.max(digests.length,sizes.length);at++) {
  const digest=typeof digests[at]==='string'&&digests[at]===digests[at+1]?digests[at]:null;
  const size=typeof sizes[at]==='number'&&sizes[at]===sizes[at+1]?sizes[at]:null;
  if(digest!==null||size!==null) return {digest,size};
 }
 return {digest:null,size:null};
}

/** Replies to an old tab held across a switch (#3525, #3527): each begun before the commit and finished after it, sent by
 * the gateway to A (`routed`, from its own line), answered 200 and whole: the file with A's own bytes, the RSC read a
 * component answer naming A's build and no other (`names`), whole: the bytes of the same read made on A twice, just
 * before it was asked, in the state it was asked in (`reference`, #3652) when those two are one fixed answer, else their one length (`referenceSizes`: a page whose answer
 * carries per-request values of a fixed length); references that differ in length too leave it not observed. The references are
 * every read made, in order (at most five, #3760): the first two in a row that agree are the reference (fixedReference), so a
 * page that alternates between two states (run 50509558944: 41946 and 41898 bytes) still gives one.
 * @param {{commit:number|null,file:{start:number,end:number,status:number|string,digest:string|null,expected:string|null,routed:0|1|null}|null,rsc:{start:number,end:number,status:number|string,type:string|null,digest:string|null,size?:number|null,reference:(string|null)[],referenceSizes?:(number|null)[],routed:0|1|null}|null}} observed */
export function delayedReplies({commit,file,rsc}) {
 if(!commit) return unknown('the switch was never confirmed: nothing crossed it');
 const wrong=[], unread=[];
 for(const [what,reply] of /** @type {[string,any][]} */ ([['file',file],['RSC read',rsc]])) {
  if(!reply) { unread.push(what); continue; }
  if(typeof reply.status==='number'&&reply.status!==200) { wrong.push(`${what} answered ${reply.status}`); continue; }
  if(reply.routed===0) { wrong.push(`${what} sent to another build`); continue; }
  if(what==='file'&&typeof reply.expected==='string'&&typeof reply.digest==='string'&&reply.digest!==reply.expected) { wrong.push('the file is not A\'s bytes'); continue; }
  if(what==='RSC read'&&reply.type!==null&&reply.type!==undefined&&!/text\/x-component/.test(reply.type)) { wrong.push(`the RSC read answered ${reply.type}`); continue; }
  const {digest:fixedDigest,size:fixedSize}=fixedReference(reply.reference,reply.referenceSizes);
  if(what==='RSC read'&&fixedDigest!==null&&typeof reply.digest==='string'&&reply.digest!==fixedDigest) { wrong.push('the RSC read is not A\'s whole answer'); continue; }
  if(what==='RSC read'&&fixedSize!==null&&typeof reply.size==='number'&&reply.size!==fixedSize) { wrong.push(`the RSC read is ${reply.size} bytes, not A's whole ${fixedSize}`); continue; }
  if(what==='RSC read'&&(reply.names==='B'||reply.names==='mixed')) { wrong.push(`the RSC read names ${reply.names}`); continue; }
  if(!(reply.start<commit&&reply.end>commit)) { unread.push(`${what} did not cross the commit`); continue; }
  if(reply.status!==200||reply.routed!==1||typeof reply.digest!=='string'||(what==='RSC read'&&!reply.type)) { unread.push(what); continue; }
  if(what==='file'&&typeof reply.expected!=='string') unread.push('A\'s bytes of the file');
  if(what==='RSC read'&&fixedDigest===null&&fixedSize===null) unread.push('a fixed reference of the RSC read');
  if(what==='RSC read'&&reply.names!=='A') unread.push('the build the RSC read names');
 }
 if(wrong.length) return fail(wrong.join('; '),{file,rsc});
 if(unread.length) return unknown(`not observed: ${unread.join(', ')}`,{file,rsc});
 return pass('the file and the RSC read each crossed the commit, sent to A and answered whole with A\'s bytes');
}

/** The middle of some numbers, or null with none. @param {number[]} values */
const median=values=>{ const sorted=[...values].sort((a,b)=>a-b); return sorted.length?sorted[Math.floor(sorted.length/2)]:null; };

/** Trigger to confirmed save, per write and per journey (#3652; spec #3498: "trigger to confirmed save or usable content
 * separately per journey"). Each write the run triggered, by its journey (what kind of write it is and where it was
 * sent), with when it was triggered (`triggered`, on the run's clock), how long its last attempt took to be answered
 * (`answered`, ms; null when that answer was lost on purpose), every attempt's answer (`statuses`) and its rows as the
 * install's own store keeps them, read back once the run is over: how many (`rows`) and when the first was written
 * (`saved`, ms after the trigger, from the row's own time on the machine's one clock). A retry is part of the write it
 * retries: its trigger is the first attempt's. A write saved before it was triggered was timed by another write's row,
 * and fails; so does one saved twice, or one acknowledged (2xx) and never saved. One whose rows were not read is
 * inconclusive. A write refused and never saved is counted, not timed. Passes with each journey's timings.
 * @param {{journey:string,phase?:string|null,triggered:number,answered:number|null,statuses:(number|string)[],rows:number|null,saved:number|null}[]} writes */
export function savedAfterTrigger(writes) {
 if(!writes.length) return unknown('no write was timed');
 const early=writes.filter(write=>write.rows===1&&typeof write.saved==='number'&&write.saved<0);
 if(early.length) return fail(`${early.length} writes were saved before they were triggered: each was timed by another write's row`,{early:early.slice(0,5)});
 const twice=writes.filter(write=>typeof write.rows==='number'&&write.rows>1);
 if(twice.length) return fail(`${twice.length} writes were saved more than once`,{twice:twice.slice(0,5)});
 const acknowledged=(/** @type {{statuses:(number|string)[]}} */ write)=>write.statuses.some(status=>typeof status==='number'&&status>=200&&status<300);
 const lost=writes.filter(write=>write.rows===0&&acknowledged(write));
 if(lost.length) return fail(`${lost.length} writes were acknowledged and never saved`,{lost:lost.slice(0,5)});
 const unread=writes.filter(write=>typeof write.rows!=='number'||(write.rows===1&&typeof write.saved!=='number'));
 if(unread.length) return unknown(`the rows of ${unread.length} writes were not read`,{unread:unread.slice(0,5)});
 const timed=writes.filter(write=>write.rows===1);
 if(!timed.length) return unknown('no write was saved');
 const journeys=Object.fromEntries([...new Set(timed.map(write=>write.journey))].map(journey=>{
  const saved=timed.filter(write=>write.journey===journey).map(write=>/** @type {number} */ (write.saved));
  return [journey,{writes:saved.length,refused:writes.filter(write=>write.journey===journey&&write.rows===0).length,savedP50:median(saved),savedMax:Math.max(...saved)}];
 }));
 return pass(`${timed.length} writes saved once each, after their trigger, in ${Object.keys(journeys).length} journeys`,{journeys});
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

/** A control the check must hold back (#3755): one that may never pass, and that is no failure of the install either,
 * such as the browser and probes placed on the install's own host. It passes when the check judged it inconclusive, and
 * fails when the check passed it (or failed it, which would make a run no-go for a placement alone). @param {Judged} judged */
export function heldBack(judged) {
 const {verdict,reason,...detail}=judged;
 if(verdict==='inconclusive') return pass(`held back: ${reason}`,detail);
 return fail(`not held back (${verdict}): ${reason}`,detail);
}

/** The run reached its end: every observation it makes was recorded. A run cut short by an error is inconclusive here,
 * so a partial run whose recorded observations all pass is never judged go. @param {boolean} reached */
export function ranToEnd(reached) {
 return reached===true?pass('the run reached its end'):unknown('the run stopped before its end; its observations are partial');
}

/** An invariant the run could not exercise: always inconclusive, with the reason recorded. @param {string} reason */
export function unexercised(reason) { return unknown(reason); }

/** The claims judged on their own, beside the run's verdict and never part of it (#3755): where the browser and probes
 * ran. A run with its browser and probes on the install's own host is inconclusive for that claim alone, as a run before
 * it was recorded holds none; what its journeys did is the run's verdict, as before. Its controls are judged with every
 * other fixture (`fixtureCoverage`), which the install area requires. */
export const separateClaims=['placement: the browser and probes on another host than the install','placement control: the browser and probes on the install\'s own host','placement control: the browser and probes on a host not identified'];

/** The judgement of a whole run: every invariant passed is go; any failure is no-go; otherwise inconclusive. The claims
 * judged on their own (`separateClaims`), recorded or missing, are not part of it. @param {Record<string,Judged>} verdicts */
export function overall(verdicts) {
 const values=Object.entries(verdicts).filter(([name])=>!separateClaims.includes(name.replace(/^missing: /,''))).map(([,judged])=>judged);
 if(!values.length) return 'inconclusive';
 if(values.some(judged=>judged.verdict==='fail')) return 'no-go';
 if(values.some(judged=>judged.verdict==='inconclusive')) return 'inconclusive';
 return 'go';
}

const checks={separatePlacement,continuity,probedAtCadence,cleanBaseline,savedAfterTrigger,coherentPairs,exactlyOnce,liveEvents,noForcedNavigation,sameOwners,noCandidateEffects,accessUnchanged,routingGate,ranToEnd,unexercised,quietStartup,privateStartup,oneOwner,exclusiveControl,distinctBuilds,noExposure,refusedRequests,failedCandidate,inFlight,inFlightAtFault,identitiesRecorded,composerUsable,competingWrites,retriedOnce,movesKept,servedBytes,delayedReplies,refreshChoice,serviceWorkerKept,accessRevoked,actorIdentity,screenTransfer,retainedCandidate};
/** The formats of the evidence a run writes (`evidence.format`), in the order they came: each the ticket that changed how
 * an observation is recorded or scored. Tickets are not numbered in the order they land, so a
 * format is placed by its position here, never by its number. An observation `defined` by a later format than the
 * evidence's was recorded under an older definition (#3532): replay judges it inconclusive, never a pass, while a
 * failure it holds stays a failure. Evidence with no format, or one not listed, is older than them all. 3526 is #3526's
 * branch before it took in #3561 (its matrix as first recorded, without #3561's owner-read correlation); 3615 is that
 * branch with #3561 taken in, whose pull request (#3615) first records the matrix. 3591 matches the owner read by its
 * render's own id and keeps a private check's own one-answer connections apart from start-up effects. 3623 takes a
 * connection for one answer only when it is an Engine's and a poll that succeeded saw it gone, and keeps a failed poll as
 * missing coverage: a start observed before it certifies none of the start-up observations. 3619 is #3619's branch before
 * it took in #3623: a Server Action's finish from the tab's own read of its answer to the end (Playwright's `finished()`
 * never resolved for one) and a failed candidate's failover witnessed by a marked read sent right after the fault, without
 * #3623's connection audit, so it sits before 3623 and certifies none of 3623's observations. 3630 is that branch with
 * #3623 taken in, whose pull request (#3630) records both: older evidence certifies none of #3619's observations. 3527, the integrated
 * replay after them, judges its observations from raw answers, bytes, rows and sockets. 3652 sends each journey's probes
 * overlapping, every 100 ms whatever an answer takes, sends the failover's marked reads from the moment a fault is asked,
 * and times every write from its trigger to its saved row. 3750, #3652's follow-up after CAIO's review (pull request #3750), gates each
 * journey's continuity on a clean baseline of A alone under the probes, and fires a fault during a commit once the commit
 * has taken effect. 3755 records where the browser and probes ran beside the install (scripts/pair-placement.mjs). */
export const evidenceFormats=[3532,3526,3561,3615,3591,3619,3623,3630,3527,3652,3750,3755];
/** The format this run writes: the last one. */
export const evidenceFormat=evidenceFormats.at(-1);
/** A format's place in that order: -1 for none, or one not listed. @param {unknown} format */
const formatRank=format=>evidenceFormats.indexOf(/** @type {number} */ (format));
/** The journeys a run probes throughout, every 100 ms: the Add-on's board page through the owner's gate among them, which
 * checks the pinned Add-on's contract on every request (#3526). */
export const journeys=['signed-out page','member page','Add-on API','health','Plan board through the gate'];
/** The continuity windows of every journey, each failed candidate's case one of them (#3526). */
const continuityWindows=['warm-up to recovery','an unready candidate and a broken pin',...failureCases];
/** The owner each synthetic identifier of the overlap must reach (#3527), fixed here so the evidence cannot name its own. */
export const syntheticOwners=[['a Turn sent before the switch','web'],['a Turn held across the switch','web'],['the Conversation\'s live read','web'],['the board stream','web'],
 ['the Screen, held by the Owner','web'],['the Screen, a second claim','web'],['a queued job (a Plan board file)','worker'],['a due timer (a held Agent change)','worker'],
 ['mail to the local sink','web'],['a callback (mail handed over)','web']].map(([id,owner])=>({id,owner}));
/** The owners of the work held through the failures: numbered identifiers, by their prefix. */
export const failureOwners=[{id:'a Turn held across the cases (',owner:'web',prefix:true,min:4},{id:'the live read of the Turn held across the cases (',owner:'web',prefix:true,min:4},{id:'a job queued as the candidate failed (',owner:'worker',prefix:true,min:12}];
/** An old tab's requests after the switch: every one A's, its build's and the owner's. */
export const oldTabOwners=[{id:'old tab: its own build\'s files',owner:'web'},{id:'old tab: its RSC reads',owner:'web'},{id:'old tab: its Server Action',owner:'web'},{id:'old tab: API ',owner:'web',prefix:true,min:2}];
/** The identities a run must record (#3527), each read from what ran, never from what was meant. */
export const identityFields=['revision','A.image','A.identity','A.build','B.image','B.identity','B.build','repeat.identity','addon.image','addon.version','engine.image','worker.image','gateway.image','db.image'];
/** Every identity the run must record is there (#3527): a missing one leaves the run unidentified, never a pass.
 * @param {Record<string,unknown>} identities */
export function identitiesRecorded(identities) {
 const value=(/** @type {string} */ path)=>path.split('.').reduce((/** @type {any} */ at,key)=>at?.[key],identities);
 const missing=identityFields.filter(path=>{ const found=value(path); return typeof found!=='string'||!found; });
 return missing.length?unknown(`${missing.join(', ')} not recorded`,{missing}):pass(`${identityFields.length} identities recorded`);
}

/** The refresh choice of an open page (#3505): a non-blocking offer appears only when a hello names a later Add-on that
 * is ready, it is withdrawn when a hello names no later version (rollback or an older Add-on), and no version change
 * reloads the page, opens a modal or shifts its layout. `kept` says the tab kept its marker and its unsaved draft.
 * @param {{before:{offer:boolean,reloaded:boolean,modal:boolean,kept:boolean,shift:number},newer:{offer:boolean,reloaded:boolean,modal:boolean,kept:boolean,shift:number},rollback:{offer:boolean,reloaded:boolean,modal:boolean,kept:boolean,shift:number},older?:{offer:boolean,reloaded:boolean,modal:boolean,kept:boolean,shift:number}}} observed */
export function refreshChoice(observed) {
 if(!observed) return unknown('no refresh observation');
 const phases=[['before',false],['newer',true],['rollback',false],...(observed.older?[['older',false]]:[])];
 const unread=phases.filter(([phase])=>!observed[phase]||['offer','reloaded','modal','kept'].some(field=>typeof observed[phase]?.[field]!=='boolean')||typeof observed[phase]?.shift!=='number').map(([phase])=>phase);
 if(unread.length) return unknown(`${unread.join(', ')} not observed`,{unread});
 const wrong=[];
 for(const [phase,want] of phases) {
  const found=observed[phase];
  if(found.offer!==want) wrong.push(`${phase}: offer ${found.offer}, expected ${want}`);
  if(found.reloaded) wrong.push(`${phase}: the page reloaded`);
  if(found.modal) wrong.push(`${phase}: a modal opened`);
  if(found.shift>0) wrong.push(`${phase}: the layout shifted ${found.shift} px`);
  if(!found.kept) wrong.push(`${phase}: the page lost its work`);
 }
 if(wrong.length) return fail(wrong.join('; '),{wrong});
 return pass('the refresh choice appeared only for a later ready Add-on, withdrew on rollback, and forced no reload, modal or shift');
}

/** A page's service worker kept across a switch and rollback (#3505): the registration stays, with the same scope,
 * script URL and script bytes in every phase. @param {{before?:any,during?:any,after?:any}} observed */
export function serviceWorkerKept(observed) {
 const phases=[['before',observed?.before],['during',observed?.during],['after',observed?.after]];
 const unread=phases.filter(([,one])=>!one||typeof one.registered!=='boolean'||typeof one.scope!=='string'||typeof one.scriptURL!=='string'||typeof one.digest!=='string').map(([phase])=>phase);
 if(unread.length) return unknown(`${unread.join(', ')} not observed`,{unread});
 const lost=phases.filter(([,one])=>!one.registered).map(([phase])=>phase);
 if(lost.length) return fail(`the service worker was not registered in ${lost.join(', ')}`,{lost});
 const before=observed.before;
 const changed=phases.filter(([,one])=>one.scope!==before.scope||one.scriptURL!==before.scriptURL||one.digest!==before.digest).map(([phase])=>phase);
 if(changed.length) return fail(`the service worker changed in ${changed.join(', ')}`,{changed});
 return pass('the service worker stayed registered with the same scope and bytes through the switch and rollback');
}

/** Access revoked at the board (#3505): each read worked before and is refused after, and the open socket was closed.
 * @param {{what:string,before:number|string,after:number|string,socketClosed?:boolean|null}[]} reads */
export function accessRevoked(reads) {
 if(!reads?.length) return unknown('no revoked read recorded');
 const denies=(/** @type {number|string} */ status)=>status===401||status===403||status===404;
 const unread=reads.filter(read=>typeof read.before!=='number'||typeof read.after!=='number'||read.socketClosed===null).map(read=>read.what);
 if(unread.length) return unknown(`${unread.length} revoked reads were not observed`,{unread});
 const wrong=reads.filter(read=>read.before!==200||!denies(read.after)||read.socketClosed===false);
 if(wrong.length) return fail(`${wrong.length} revoked reads were not refused after the removal`,{wrong});
 return pass(`${reads.length} reads each moved from allowed to refused, with the open socket closed`);
}

/** Identity on durable rows and history (#3505): every actor a row or history entry names is the one that acted.
 * @param {{what:string,actual:string,expected:string}[]} readings */
export function actorIdentity(readings) {
 if(!readings?.length) return unknown('no actor reading recorded');
 const unread=readings.filter(reading=>typeof reading.actual!=='string'||!reading.actual||typeof reading.expected!=='string'||!reading.expected).map(reading=>reading.what);
 if(unread.length) return unknown(`${unread.length} actor readings were not observed`,{unread});
 const wrong=readings.filter(reading=>reading.actual!==reading.expected);
 if(wrong.length) return fail(`${wrong.length} acts or history entries named another actor`,{wrong});
 return pass(`${readings.length} acts and history entries each named their own actor`);
}

/** A safe Screen transfer (#3505, ADR 0060): the Owner gave control back, the second Member took it, the Engine's lease
 * names a person, and the previous holder's next claim was refused while the new one held it.
 * @param {{gaveBack:boolean, taken:boolean, holder:string|null, secondRefused:boolean}} observed */
export function screenTransfer(observed) {
 if(!observed) return unknown('no Screen transfer observed');
 const missing=['gaveBack','taken','secondRefused'].filter(field=>typeof observed[field]!=='boolean');
 if(missing.length||typeof observed.holder!=='string') return unknown(`${missing.join(', ')||'holder'} not observed`);
 if(!observed.gaveBack) return fail('the Owner did not give control back');
 if(!observed.taken) return fail('the second Member could not take control after the give-back');
 if(observed.holder!=='human') return fail(`the Engine lease did not name a person after the transfer (${observed.holder})`);
 if(!observed.secondRefused) return fail('the previous holder\'s claim was not refused while the new holder held control');
 return pass('control transferred safely from the Owner to the second Member, with the previous holder refused');
}

/** A candidate kept for its open document (#3505): it served a candidate-era tab after rollback and was not retired
 * while that document was still open, whatever time elapsed. @param {{elapsedMs:number|null, served:boolean|null, retired:boolean|null}} observed */
export function retainedCandidate(observed) {
 if(!observed||typeof observed.elapsedMs!=='number'||typeof observed.served!=='boolean'||typeof observed.retired!=='boolean') return unknown('the candidate\'s retention was not observed');
 if(observed.retired) return fail('the candidate was retired while its document was still open');
 if(!observed.served) return fail('the candidate did not serve its open document after rollback');
 return pass(`the candidate still served its open document after ${Math.round(observed.elapsedMs)} ms`);
}

/** Every observation a complete run records (`scripts/check-install-pair-handoff.mjs`), by name, with the check that
 * judges it, for a deliberately broken fixture `fixture: true`, and the evidence format that first records it as it is
 * now (`defined`, none for the first); replay requires each one. */
export const expectedObservations=[
 ...journeys.flatMap(journey=>[...continuityWindows.map(window=>({name:`continuity: ${journey}, ${window}`,check:'continuity'})),{name:`broken fixture: service gap (${journey})`,check:'continuity',fixture:true}]),
 // The probes themselves at the cadence asked in every window (#3652), and a probe sampling at a third of it caught.
 ...journeys.map(journey=>({name:`cadence: ${journey}, every window`,check:'probedAtCadence',defined:3652})),
 {name:'broken fixture: the member page probed at a third of the cadence',check:'probedAtCadence',fixture:true,defined:3652},
 // Each journey's baseline gate, A alone under the probes before the switch (#3652's follow-up), and a dirty one caught.
 ...journeys.map(journey=>({name:`baseline: ${journey}, A alone under the probes`,check:'cleanBaseline',defined:3750})),
 {name:'broken fixture: a dirty baseline, A alone waiting over the limit',check:'cleanBaseline',fixture:true,defined:3750},
 // The page candidate's start (#3523).
 {name:'candidate start-up: first start, before traffic and while warming',check:'quietStartup',defined:3623},
 {name:'candidate start-up: repeated starts',check:'quietStartup',defined:3623},
 {name:'candidate start-up: private signed-in checks',check:'privateStartup',defined:3623},
 {name:'broken fixture: a candidate started as a second owner',check:'quietStartup',fixture:true},
 {name:'coherent pairs: probes, new tab and voluntary refresh',check:'coherentPairs',defined:3527,browserVisits:2},
 {name:'broken fixture: mixed pair',check:'coherentPairs',fixture:true},
 // Open tabs across builds (#3525).
 {name:'build identities: repeat and changed builds each distinct',check:'distinctBuilds'},
 {name:'broken fixture: two builds under one identity',check:'distinctBuilds',fixture:true},
 {name:'old tab: delayed replies across the switch, of its own build',check:'delayedReplies',defined:3527},
 {name:'broken fixture: a delayed reply cut short',check:'delayedReplies',fixture:true,defined:3527},
 {name:'old tab: lazily loaded files of its own build',check:'servedBytes',defined:3527},
 {name:'old tab: API after the switch',check:'exactlyOnce'},
 {name:'old tab: Server Action saved exactly once after the switch',check:'exactlyOnce',defined:3630},
 {name:'old tab: Server Action saved exactly once after rollback',check:'exactlyOnce',defined:3630},
 {name:'old tab: no forced navigation after its Server Action',check:'noForcedNavigation'},
 {name:'old tab: no forced navigation on an in-app move after the switch',check:'noForcedNavigation'},
 {name:'old tab: draft kept across the switch, its Server Action and rollback',check:'noForcedNavigation'},
 {name:'old tab: every request served by the build that drew it, its API by the owner',check:'oneOwner',defined:3527,owners:oldTabOwners},
 {name:'candidate-era tab after rollback: files, RSC read and Server Action on its own build',check:'exactlyOnce',defined:3630},
 {name:'candidate-era tab after rollback: its files are its build\'s own bytes',check:'servedBytes',defined:3527},
 {name:'candidate-era tab after rollback: no forced navigation',check:'noForcedNavigation'},
 {name:'fail closed: an unknown identity and a retired build are refused',check:'refusedRequests'},
 {name:'no Server Action key exposed: client files, pages, image metadata, logs and evidence',check:'noExposure'},
 {name:'broken fixture: old tab routed to the other build, its files',check:'servedBytes',fixture:true,defined:3527},
 {name:'broken fixture: misdirected Server Action',check:'exactlyOnce',fixture:true},
 {name:'broken fixture: unintended navigation, an old tab\'s RSC read on the other build',check:'noForcedNavigation',fixture:true},
 {name:'broken fixture: lost draft, an old tab reloaded',check:'noForcedNavigation',fixture:true},
 {name:'broken fixture: API skew, an old tab\'s API answered off the owner',check:'oneOwner',fixture:true},
 {name:'broken fixture: unknown identity served by the current build',check:'refusedRequests',fixture:true},
 {name:'broken fixture: the key in the server manifest that holds it',check:'noExposure',fixture:true},
 {name:'writes during the overlap, read back after rollback',check:'exactlyOnce',defined:3527},
 {name:'moves: each intended move kept once, on its card, list and position, after the rollback',check:'movesKept',defined:3527,moves:[{label:'baseline move to Doing',position:1000},{label:'a move to Done during the overlap',position:2000}]},
 {name:'broken fixture: a move read back on another list',check:'movesKept',fixture:true,defined:3527},
 {name:'lost acknowledgement and retry: comment exactly once',check:'retriedOnce',defined:3527},
 {name:'broken fixture: a retry refused while its comment was stored',check:'retriedOnce',fixture:true,defined:3527},
 {name:'the Plan board composer, its answer cut: saved and drawn once, the box usable, nothing thrown',check:'composerUsable',defined:3527},
 {name:'broken fixture: the composer stuck on a cut answer',check:'composerUsable',fixture:true,defined:3527},
 {name:'a page drawn by B draws an Agent mid-Turn working, read from the owner',check:'exactlyOnce',defined:3591},
 {name:'Agent events exactly once',check:'exactlyOnce'},
 // Every write timed from its trigger to its saved row, per journey (#3652), and a write timed by another's row caught.
 {name:'trigger to save: every write saved once, after its trigger',check:'savedAfterTrigger',defined:3652},
 {name:'broken fixture: a write timed by another write\'s row',check:'savedAfterTrigger',fixture:true,defined:3652},
  // A candidate that fails at each boundary of a switch (#3526): its routing and the work in flight, each with a broken
 // twin of the case's own record the check must catch; the writes across the failure where B acknowledged one first.
 ...failureCases.flatMap(label=>[
  // A fault during the commit lands once it has taken effect since #3652's follow-up (3750).
  {name:`failure: ${label}: routing`,check:'failedCandidate',defined:label.endsWith(', during commit')?3750:witnessedCases.includes(label)?3652:3615},
  {name:`broken fixture: failure: ${label}: routing`,check:'failedCandidate',fixture:true,defined:3615},
  // After an acknowledged write the work in flight holds the candidate-era tab's Server Action, whose status is judged by
  // the tab's own read of its answer (#3619), so it is defined by the format that records that read.
  {name:`failure: ${label}: work in flight`,check:'inFlight',defined:label.endsWith('after an acknowledged write')?3630:3615},
  {name:`broken fixture: failure: ${label}: work in flight`,check:'inFlight',fixture:true,defined:3615},
  ...(heldCases.includes(label)?[{name:`failure: ${label}: a write in flight on the candidate at the fault`,check:'inFlightAtFault',defined:3527},
   {name:`broken fixture: failure: ${label}: a write sent only after the fault`,check:'inFlightAtFault',fixture:true,defined:3527}]:[]),
  ...(label.endsWith('after an acknowledged write')?[{name:`failure: ${label}: writes across the failure exactly once`,check:'exactlyOnce',defined:3630},
   {name:`broken fixture: failure: ${label}: writes across the failure exactly once`,check:'exactlyOnce',fixture:true,defined:3615}]:[])]),
 {name:'broken fixture: failure: mismatched candidate, after an acknowledged write: the acknowledged choice rewound after the route back',check:'exactlyOnce',fixture:true,defined:evidenceFormat},
 {name:'failures: the Turns, streams and a queued job in flight across every case, each with its one owner',check:'oneOwner',defined:3527,owners:failureOwners},
 {name:'failures: the Plan board gate and the denied board through every case',check:'accessUnchanged',defined:3615},
 {name:'broken fixture: no per-request failover, a dead candidate leaves pages unanswered',check:'continuity',fixture:true,defined:3615},
 {name:'broken fixture: no per-request failover, the marked reads tried on the dead candidate alone',check:'failedCandidate',fixture:true,defined:3652},
 {name:'broken fixture: a kill during the commit fired before it took effect',check:'failedCandidate',fixture:true,defined:3750},
 {name:'broken fixture: a write resent to A after the candidate failed',check:'inFlight',fixture:true,defined:3615},
 {name:'competing same-key writes from A and B, serialized by the one owner',check:'competingWrites',defined:3527},
 {name:'broken fixture: both competing writes refused, one of them stored',check:'competingWrites',fixture:true,defined:3527},
 // One owner for every stateful piece (#3523).
 {name:'Screen control stays exclusive across generations against a second claim',check:'exclusiveControl',defined:3527,whole:true},
 {name:'broken fixture: the Owner\'s Screen socket closed between phases',check:'exclusiveControl',fixture:true,defined:3527,whole:true},
 {name:'broken fixture: dual Screen claim through a second owner',check:'exclusiveControl',fixture:true},
 {name:'one owner and one effect per synthetic identifier',check:'oneOwner',defined:3527,owners:syntheticOwners},
 {name:'broken fixture: one delivery split into two rows',check:'oneOwner',fixture:true,defined:3527,owners:syntheticOwners},
 {name:'broken fixture: dual delivery to a second owner',check:'oneOwner',fixture:true},
 {name:'broken fixture: a delivery routed to the page process',check:'oneOwner',fixture:true},
 {name:'broken fixture: duplicate effect',check:'exactlyOnce',fixture:true},
 {name:'broken fixture: lost write (a rewind)',check:'exactlyOnce',fixture:true},
 {name:'board stream on A: every move once, in order, across generations',check:'liveEvents',defined:3527},
 {name:'broken fixture: missing live event',check:'liveEvents',fixture:true},
 {name:'single owners: gateway, web A, worker, Add-on, Engine, database',check:'sameOwners'},
 {name:'database: roles, grants and migrations unchanged',check:'sameOwners'},
 {name:'one worker, never a second',check:'sameOwners'},
 {name:'one Turn socket owner while B warms',check:'sameOwners'},
 {name:'access: the private board stays refused',check:'accessUnchanged'},
 {name:'broken fixture: widened access',check:'accessUnchanged',fixture:true},
 {name:'routing gate: a ready, pinned candidate accepted; an unready one and a broken pin refused',check:'routingGate'},
 {name:'identities: revision, both apps\' images and builds, the pinned Add-on, Engine, worker and gateway',check:'identitiesRecorded',defined:3527},
 // Where the browser and probes ran (#3755): another host than the install's, shown by each side's kernel, or no
 // separation is claimed; and the control a run on the install's own host must be held back as, never passed.
 {name:'placement: the browser and probes on another host than the install',check:'separatePlacement',defined:3755},
 {name:'placement control: the browser and probes on the install\'s own host',check:'separatePlacement',fixture:true,expect:'inconclusive',defined:3755},
 {name:'placement control: the browser and probes on a host not identified',check:'separatePlacement',fixture:true,expect:'inconclusive',defined:3755},
 // Open-tab, board and Agent continuity (#3505).
 {name:'old tab: hashed board assets of the board page',check:'servedBytes'},
 {name:'broken fixture: hashed board assets from another build',check:'servedBytes',fixture:true},
 {name:'old tab: service worker kept across the switch and rollback',check:'serviceWorkerKept'},
 {name:'broken fixture: the service worker was lost',check:'serviceWorkerKept',fixture:true},
 {name:'board page: refresh choice only on readiness, withdrawn on rollback, no forced reload or layout shift',check:'refreshChoice'},
 {name:'broken fixture: the refresh choice stayed after rollback',check:'refreshChoice',fixture:true},
 {name:'broken fixture: a newer version reloaded the board page',check:'refreshChoice',fixture:true},
 {name:'board page: the two Members\' live streams each carried every event once, in order',check:'liveEvents'},
 {name:'board page: the second Member\'s live stream carried every event once, in order',check:'liveEvents'},
 {name:'broken fixture: a live event missed the second Member\'s tab',check:'liveEvents',fixture:true},
 {name:'two Members and a board Agent: list, comments and move kept once',check:'exactlyOnce'},
 {name:'broken fixture: a Member\'s comment stored twice',check:'exactlyOnce',fixture:true},
 {name:'two Members and a board Agent: each act and history entry names its own actor',check:'actorIdentity'},
 {name:'broken fixture: an Agent\'s act recorded as another actor',check:'actorIdentity',fixture:true},
 {name:'revoked access: a removed Member\'s read and socket are refused',check:'accessRevoked'},
 {name:'broken fixture: a removed Member still read the board',check:'accessRevoked',fixture:true},
 {name:'Screen control: safe transfer to the second Member after the Owner gave it back',check:'screenTransfer'},
 {name:'broken fixture: a Screen transfer left two holders',check:'screenTransfer',fixture:true},
 {name:'candidate kept for its open tab, not retired on elapsed time',check:'retainedCandidate'},
 {name:'broken fixture: candidate retired on a timer with its tab open',check:'retainedCandidate',fixture:true},
 {name:'the run reached its end',check:'ranToEnd'},
];
/** The checks whose first argument is a journey's samples, which a compacted file names by their journey (#3527, #3652). */
const sampleChecks=['continuity','probedAtCadence','cleanBaseline'];
/** Every verdict of a run judged again from the observations its evidence file holds (`observations.<name>` is
 * `{check, args}`, with `expect: 'fail'` for a deliberately broken fixture, judged by `caught`, or `expect: 'inconclusive'`
 * for a control the check must hold back, judged by `heldBack`), never from a verdict
 * written beside them. `coherentPairs`'s allowed set is recorded as `[{from, identities}]`, the identities allowed from
 * each time on. Every expected observation the file lacks, or holds under another check or fixture kind, gets an
 * inconclusive `missing: <name>` verdict, so evidence with any observation left out is never go, while a failure it
 * does hold stays no-go. @param {{format?:number,observations?:Record<string,{check:string,args:any[],expect?:'fail'|'inconclusive'}>}} evidence
 * @param {{name:string,check:string,fixture?:boolean,defined?:number}[]} [expected] the observations required, every one of a run by default */
export function judgeAgain(evidence,expected=expectedObservations) {
 /** @type {Record<string,Judged>} */
 const verdicts={};
 const format=Number.isInteger(/** @type {any} */ (evidence).format)?/** @type {any} */ (evidence).format:0;
 for(const [name,{check,args:recorded,expect}] of Object.entries(evidence.observations??{})) {
  const judge=/** @type {Record<string,(...args:any[])=>Judged>} */ (checks)[check];
  // A continuity window's samples named by their journey (`{journey}`, compacted) are that journey's samples as recorded.
  const args=sampleChecks.includes(check)&&recorded?.[0]&&typeof recorded[0]==='object'&&!Array.isArray(recorded[0])&&typeof recorded[0].journey==='string'?[/** @type {any} */ (evidence).journeys?.[recorded[0].journey]??[],...recorded.slice(1)]:recorded;
  if(!judge) { verdicts[name]=unknown(`no check named ${check}`); continue; }
  const rule=/** @type {any} */ (expected.find(found=>found.name===name)??{});
  // What a check is held to comes from here, never from the evidence (#3527): the owners each identifier must reach, the
  // Screen judged whole, the browser visits a run makes.
  const given=check==='coherentPairs'?[args[0],allowedFrom(args[1]),{browserVisits:rule.browserVisits??0}]
   :check==='oneOwner'&&rule.owners?[args[0],rule.owners]
   :check==='exclusiveControl'&&rule.whole?[{...args[0],whole:true}]
   :check==='movesKept'&&rule.moves?[args[0],rule.moves]:args;
  let judged;
  try { judged=judge(...given); } catch(error) { judged=unknown(`the observation could not be read: ${String(/** @type {Error} */ (error)?.message).slice(0,80)}`); }
  judged=expect==='fail'?caught(judged):expect==='inconclusive'?heldBack(judged):judged;
  // Recorded before the observation was defined as it is now (#3532): it certifies nothing, but a failure stays one.
  const defined=rule.defined??0;
  verdicts[name]=defined&&formatRank(format)<formatRank(defined)&&judged.verdict!=='fail'?unknown(`recorded in evidence format ${format||'before formats'}, before this observation was defined as it is now (${defined})`,{was:judged.verdict}):judged;
 }
 const expectOf=(/** @type {string} */ name)=>/** @type {any} */ (expected.find(found=>found.name===name))?.expect??'fail';
 for(const {name,check,fixture} of expected) {
  const found=evidence.observations?.[name];
  if(!found) verdicts[`missing: ${name}`]=unknown('the evidence does not hold this observation, so the run is incomplete');
  else if(found.check!==check||(found.expect??null)!==(fixture?expectOf(name):null)) verdicts[`missing: ${name}`]=unknown(`recorded as ${found.check}${found.expect?` (fixture, ${found.expect})`:''}, not as ${check}${fixture?` (fixture, ${expectOf(name)})`:''}`);
 }
 // The baseline gate (#3652's follow-up): a journey whose baseline of A alone under the probes is not clean has nothing
 // to tell the handoff's waits from the probes' own load, so each of its continuity windows is judged neither pass nor
 // fail. A journey with no gate recorded (evidence before the gate) is left as judged, its gate reported missing.
 for(const journey of journeys) {
  const gate=verdicts[`baseline: ${journey}, A alone under the probes`];
  if(!gate||gate.verdict==='pass') continue;
  for(const [name,judged] of Object.entries(verdicts)) if(name.startsWith(`continuity: ${journey}, `)) verdicts[name]=unknown(`baseline not clean: ${gate.reason}`,{was:judged.verdict,wasReason:judged.reason});
 }
 return verdicts;
}

/** A run in a few lines, for the job's summary and the end of its log (#5321): go, no-go or inconclusive, and each verdict
 * that is not a pass. The area ends green on a no-go, so this is where it is said. @param {Record<string,Judged>} verdicts */
export function summaryOf(verdicts) {
 const rest=Object.entries(verdicts).filter(([,{verdict}])=>verdict!=='pass');
 const said=`The isolated pair handoff proof: ${overall(verdicts)}.`;
 if(!rest.length) return `${said} Every verdict passed.`;
 return [`${said} Not passed:`,...rest.map(([name,{verdict,reason}])=>`- ${name}: ${verdict}: ${reason}${separateClaims.includes(name.replace(/^missing: /,''))?' (judged apart)':''}`)].join('\n');
}

/** The broken fixtures a run did not catch: every observation expected to fail whose verdict is not a pass of `caught`.
 * @param {{observations?:Record<string,{check:string,args:any[],expect?:'fail'|'inconclusive'}>}} evidence */
export function missedFixtures(evidence) {
 const verdicts=judgeAgain(evidence);
 return Object.entries(evidence.observations??{}).filter(([name,{expect}])=>Boolean(expect)&&verdicts[name].verdict!=='pass').map(([name])=>name);
}
/** The evidence with every continuity window's samples named by their journey instead of copied (#3527): the same file,
 * judged the same, without each journey's samples repeated in every window. Only samples identical to a journey's own
 * are named; any other stays as it was. @param {any} evidence */
export function compacted(evidence) {
 const journeysOf=evidence.journeys??{};
 const same=(/** @type {unknown} */ samples)=>Object.keys(journeysOf).find(name=>JSON.stringify(journeysOf[name])===JSON.stringify(samples))??null;
 const cache=new Map();
 const observations=Object.fromEntries(Object.entries(evidence.observations??{}).map(([name,observed])=>{
  const first=/** @type {any} */ (observed).args?.[0];
  if(!sampleChecks.includes(/** @type {any} */ (observed).check)||!Array.isArray(first)) return [name,observed];
  if(!cache.has(first)) cache.set(first,same(first));
  const journey=cache.get(first);
  return [name,journey?{.../** @type {any} */ (observed),args:[{journey},.../** @type {any} */ (observed).args.slice(1)]}:observed];
 }));
 // The verdicts written beside the observations are left out: replay judges them again from the observations alone.
 const rest=Object.fromEntries(Object.entries(evidence).filter(([key])=>key!=='verdicts'));
 return {...rest,observations};
}

/** Whether a run's broken fixtures are all there and all caught (#3527): every fixture a complete run records, by its
 * name, its check and its kind, each judged caught. A fixture missing, recorded under another check or not as a fixture,
 * or not caught, keeps the area from passing; one recorded beyond those expected is listed, and missed if not caught.
 * This is the area's coverage of its fixtures only: the run's verdict is judgeAgain's.
 * @param {{format?:number,observations?:Record<string,{check:string,args:any[],expect?:'fail'|'inconclusive'}>}} evidence */
export function fixtureCoverage(evidence) {
 const verdicts=judgeAgain(evidence);
 const wanted=expectedObservations.filter(found=>found.fixture);
 const missing=[], miskinded=[], missed=[];
 for(const {name,check,expect='fail'} of /** @type {any[]} */ (wanted)) {
  const found=evidence.observations?.[name];
  if(!found) missing.push(name);
  else if(found.check!==check||found.expect!==expect) miskinded.push(name);
  else if(verdicts[name]?.verdict!=='pass') missed.push(name);
 }
 const extra=Object.entries(evidence.observations??{}).filter(([name,{expect}])=>Boolean(expect)&&!wanted.some(found=>found.name===name)).map(([name])=>name);
 missed.push(...extra.filter(name=>verdicts[name]?.verdict!=='pass'));
 return {expected:wanted.length,caught:wanted.length-missing.length-miskinded.length-missed.filter(name=>!extra.includes(name)).length,missing,miskinded,missed,extra,complete:!missing.length&&!miskinded.length&&!missed.length};
}
/** @param {{from:number,identities:string[]}[]} steps */
export const allowedFrom=steps=>(/** @type {number} */ at)=>[...steps].filter(step=>step.from<=at).pop()?.identities??[];

// `node scripts/pair-handoff-verdict.mjs <evidence.json>` prints every verdict again; with `--fixtures` it exits 1 when a
// deliberately broken fixture went uncaught, which is what the install area requires of a run; with `--summary` it says
// go or no-go and each verdict that is not a pass (`summaryOf`).
if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href) {
 const { readFileSync }=await import('node:fs');
 const evidence=JSON.parse(readFileSync(process.argv[2],'utf8'));
 // `--compact <out>` writes the evidence with each continuity window's samples named by their journey (`compacted`).
 if(process.argv[3]==='--compact') {
  const { writeFileSync }=await import('node:fs');
  writeFileSync(process.argv[4],`${JSON.stringify(compacted(evidence))}\n`);
  process.exit(0);
 }
 if(process.argv[3]==='--fixtures') {
  const coverage=fixtureCoverage(evidence);
  if(!coverage.complete) {
   for(const [what,names] of [['missing',coverage.missing],['recorded under another check or kind',coverage.miskinded],['not caught',coverage.missed]]) if(names.length) console.error(`pair handoff: broken fixtures ${what}: ${names.join(', ')}`);
   process.exit(1);
  }
  console.log(`pair handoff: all ${coverage.expected} expected broken fixtures recorded and caught${coverage.extra.length?` (and ${coverage.extra.length} more)`:''}; the run's own verdict is judged apart`);
  process.exit(0);
 }
 const verdicts=judgeAgain(evidence);
 if(process.argv[3]==='--summary') { console.log(summaryOf(verdicts)); process.exit(0); }
 console.log(JSON.stringify({overall:overall(verdicts),verdicts:Object.fromEntries(Object.entries(verdicts).map(([name,judged])=>[name,`${judged.verdict}: ${judged.reason}`]))},null,1));
}
