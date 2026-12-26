import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accessUnchanged, delayedReplies, fixedReference, baselineLimit, blindness, caught, cleanBaseline, overlapIn, probedAtCadence, savedAfterTrigger, coherentPairs, continuity, exactlyOnce, judgeAgain, liveEvents, missedFixtures, noCandidateEffects, noForcedNavigation, overall, expectedObservations, journeys, routingGate, sameOwners, unexercised, evidenceFormat, failureCases, heldCases, heldBack, routedEffect, separateClaims, summaryOf } from '../scripts/pair-handoff-verdict.mjs';

// #3502: every invariant of the isolated pair handoff proof has a passing control and a deliberately broken
// counterexample its check catches, on bounded fixtures from one fixed seed, so the checks the live run judges by are
// shown to fail when they should (scripts/pair-handoff-verdict.mjs). The live run's own broken fixtures are in
// scripts/check-install-pair-handoff.mjs.
const seed=3502;
/** mulberry32: the same stream of numbers in [0,1) for the same seed. */
const random=(state=>()=>{ state|=0; state=state+0x6d2b79f5|0; let t=Math.imul(state^state>>>15,1|state); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; })(seed);
const window={from:0,to:10000};
const limits={cadence:100,blindLimit:2000};
/** A probe every 100 ms (with up to 20 ms of jitter) answering in 5 to 25 ms. */
const probe=()=>Array.from({length:100},(_,index)=>{ const at=index*100+Math.floor(random()*20); return {at,end:at+5+Math.floor(random()*20),ok:true,status:200,identity:'A'}; });
/** A passing observation, and a broken one its check catches, for each check. */
const passing = {
  continuity: [[0, 100, 200].map(at => ({ at, end: at + 10, ok: true })), { from: 0, to: 200 }, { cadence: 100, blindLimit: 2000 }],
  noCandidateEffects: [[], 40],
  coherentPairs: [[{ at: 0, identity: 'A' }, ...[1, 2].map(at => ({ at, identity: 'A', browser: true, status: 200, executed: true, failed: [], assets: [{ path: '/_next/static/a.js', dplIdentity: 'A', status: 200, identity: 'A', digest: 'da', expected: 'da' }] }))], [{ from: 0, identities: ['A'] }]],
  exactlyOnce: [[{ key: 'saved', count: 1 }]],
  noForcedNavigation: [{ opened: 'm', now: 'm', moved: true }],
  unexercised: ['not exercised in isolation'],
  liveEvents: [['a'], ['a']],
  sameOwners: [{ worker: 'w@1' }, { worker: 'w@1' }],
  accessUnchanged: [[{ what: 'private board', before: 404, after: 404 }]],
  routingGate: [[{ what: 'ready, pinned', expected: 'accepted', routed: true }]],
  ranToEnd: [true],
  separatePlacement: [{ install: { boot: '8cf8f245-bcc4-4817-bee4-59d9a3071f05' }, driver: { boot: '0f1e2d3c-4b5a-4968-8776-655443322110' }, clock: { start: { offset: 2, trip: 1 }, end: { offset: 3, trip: 1 } } }],
  quietStartup: [{ sampled: 40, effects: [], privateReads: [{ at: 1, what: 'home', method: 'GET' }] }],
  privateStartup: [{ sampled: 40, ready: 10, unread: [], effects: [], privateReads: [{ at: 1, what: 'GET /rest/v1/people', method: 'GET' }],
    pages: ['home', 'account'].map(page => ({ page, status: 200, location: null, build: 'B', signedIn: true, signInForm: false })) }],
  oneOwner: [[{ id: 'callback-1', owner: 'web', destinations: ['web'], effects: 1 }]],
  exclusiveControl: [{ holders: ['Owner'], secondClaim: 'refused', lease: 'human', pageProcess: 421, handshake: true, ownerClosed: null, ownerName: 'Owner', refusals: [{ phase: 'overlap', refused: 'held', by: 'Owner' }, { phase: 'after rollback', refused: 'held', by: 'Owner' }] }],
  distinctBuilds: [[{ name: 'A', identity: 'ga' }, { name: 'B', identity: 'gb' }]],
  noExposure: [[{ place: 'client files', found: false }]],
  refusedRequests: [[{ what: 'unknown identity', status: 421 }]],
  failedCandidate: [{ boundary: 'before routing', fault: { at: 5 }, validated: { at: 10, passed: false }, commit: null, candidateLines: 0, visits: [{ at: 1, identity: 'A' }], held: { turns: 1, boardStream: true, conversationStream: true }, addon: { running: 'sha256:a', pinned: 'sha256:a' } }],
  inFlight: [[{ what: 'a page', method: 'GET', status: 200, to: ['candidate', 'web'], sent: [600, 600] }]],
  inFlightAtFault: [{ began: true, sentBeforeFault: true }],
  competingWrites: [{ sides: [{ side: 'A', status: 200, text: 'a' }, { side: 'B', status: 409, text: 'b' }], reads: ['a', 'a'] }],
  retriedOnce: [{ retry: { status: 201, id: 'c1', complete: true }, persisted: [{ id: 'c1', card: 'k', author: 'p', key: 'r' }], added: 1, frames: 1, expected: { card: 'k', author: 'p', key: 'r' } }],
  movesKept: [{ intended: [{ label: 'baseline move to Doing', actor: 'p', card: 'k', list: 'Doing', position: 1000, status: 200, recorded: [{ id: '6', actor: 'p', card: 'k', list: 'Doing', position: 1000 }] },
    { label: 'a move to Done during the overlap', actor: 'p', card: 'k', list: 'Done', position: 2000, status: 200, recorded: [{ id: '7', actor: 'p', card: 'k', list: 'Done', position: 2000 }] }],
  persisted: [{ id: '6', actor: 'p', card: 'k', list: 'Doing', position: 1000 }, { id: '7', actor: 'p', card: 'k', list: 'Done', position: 2000 }] }],
  servedBytes: [[{ file: '/_next/static/a.js', status: 200, digest: 'da', expected: 'da' }], { executed: true }],
  delayedReplies: [{ commit: 50, file: { start: 10, end: 90, status: 200, digest: 'f', expected: 'f', routed: 1 }, rsc: { start: 12, end: 95, status: 200, type: 'text/x-component', digest: 'r', names: 'A', reference: ['r', 'r'], routed: 1 } }],
  composerUsable: [{ attempts: [{ request: 'k1', body: 'w1', cut: true }, { request: 'k1', body: 'w1', cut: false }, { request: 'k2', body: 'w2', cut: false }], errors: [], drawnBy: 'B',
    first: { words: 'w1', cleared: true, drawn: 1, drawnId: 'c1', persisted: [{ id: 'c1', card: 'k', author: 'p', key: 'k1' }], saveFailed: 0 },
    second: { words: 'w2', cleared: true, drawn: 1, drawnId: 'c2', persisted: [{ id: 'c2', card: 'k', author: 'p', key: 'k2' }] }, expected: { card: 'k', author: 'p' } }],
  identitiesRecorded: [{ revision: 'abc', A: { image: 'sha256:a', identity: 'ga', build: 'ba' }, B: { image: 'sha256:b', identity: 'gb', build: 'bb' }, repeat: { identity: 'gr' }, addon: { image: 'sha256:p', version: '0.8.0' }, engine: { image: 'sha256:e' }, worker: { image: 'sha256:w' }, gateway: { image: 'sha256:g' }, db: { image: 'sha256:d' } }],
  probedAtCadence: [[0, 100, 200, 300].map(at => ({ at, end: at + 320, ok: true })), [{ name: 'warm-up', from: 0, to: 700 }], { cadence: 100 }],
  cleanBaseline: [[0, 100, 200, 300].map(at => ({ at, end: at + 650, ok: true })), { from: 0, to: 1000 }],
  savedAfterTrigger: [[{ journey: 'a card move', triggered: 10, answered: 80, statuses: [200], rows: 1, saved: 40 }, { journey: 'a comment', triggered: 20, answered: null, statuses: ['lost', 201], rows: 1, saved: 30 }, { journey: 'a comment', triggered: 30, answered: 20, statuses: [502], rows: 0, saved: null }]],
  refreshChoice: [{ before: { offer: false, reloaded: false, modal: false, kept: true, shift: 0 }, newer: { offer: true, reloaded: false, modal: false, kept: true, shift: 0 }, rollback: { offer: false, reloaded: false, modal: false, kept: true, shift: 0 }, older: { offer: false, reloaded: false, modal: false, kept: true, shift: 0 } }],
  serviceWorkerKept: [{ before: { registered: true, scope: 'http://x/plan/addon/', scriptURL: 'http://x/plan/addon/sw.js', digest: 'd1' }, during: { registered: true, scope: 'http://x/plan/addon/', scriptURL: 'http://x/plan/addon/sw.js', digest: 'd1' }, after: { registered: true, scope: 'http://x/plan/addon/', scriptURL: 'http://x/plan/addon/sw.js', digest: 'd1' } }],
  accessRevoked: [[{ what: 'removed Member read', before: 200, after: 404, socketClosed: true }]],
  actorIdentity: [[{ what: 'Agent comment', actual: 'agent-1', expected: 'agent-1' }]],
  screenTransfer: [{ gaveBack: true, taken: true, holder: 'human', secondRefused: true }],
  retainedCandidate: [{ elapsedMs: 60000, served: true, retired: false }],
};
const broken = {
  // The control a run on the install's own host is held back as: one kernel on both sides.
  separatePlacement: [{ install: { boot: '8cf8f245-bcc4-4817-bee4-59d9a3071f05' }, driver: { boot: '8cf8f245-bcc4-4817-bee4-59d9a3071f05' } }],
  continuity: [[0, 100, 200].map(at => ({ at, end: at + 10, ok: false, status: 502 })), { from: 0, to: 200 }, { cadence: 100, blindLimit: 2000 }],
  coherentPairs: [[{ at: 0, identity: 'A' }], [{ from: 0, identities: ['B'] }]],
  exactlyOnce: [[{ key: 'twice', count: 2 }]],
  liveEvents: [['a'], []],
  quietStartup: [{ sampled: 40, effects: [{ at: 1, what: 'engine:9119', kind: 'connection' }] }],
  oneOwner: [[{ id: 'callback-1', owner: 'web', destinations: ['web', 'second owner'], effects: 1 }]],
  exclusiveControl: [{ holders: ['Owner', 'Member'], secondClaim: 'granted', lease: 'human' }],
  distinctBuilds: [[{ name: 'A', identity: 'ga' }, { name: 'B', identity: 'ga' }]],
  noExposure: [[{ place: 'server manifest', found: true }]],
  refusedRequests: [[{ what: 'unknown identity', status: 200 }]],
  noForcedNavigation: [{ opened: 'm', now: '' }],
  accessUnchanged: [[{ what: 'private board', before: 404, after: 200 }]],
  failedCandidate: [{ boundary: 'before routing', fault: { at: 5 }, validated: { at: 10, passed: false }, commit: null, candidateLines: 1, visits: [{ at: 1, identity: 'A' }] }],
  inFlight: [[{ what: 'a write', method: 'POST', status: 200, to: ['candidate', 'web'], sent: [700, 700], stored: 1 }]],
  inFlightAtFault: [{ began: true, sentBeforeFault: false }],
  composerUsable: [{ attempts: [{ request: 'k1', body: 'w1', cut: true }, { request: 'k1', body: 'w1', cut: false }], errors: ['TypeError: x'], first: { words: 'w1', cleared: false, drawn: 0, drawnId: null, persisted: [{ id: 'c1', card: 'k', author: 'p', key: 'k1' }], saveFailed: 0 }, second: null, expected: { card: 'k', author: 'p' } }],
  competingWrites: [{ sides: [{ side: 'A', status: 409, text: 'a' }, { side: 'B', status: 409, text: 'b' }], reads: ['a', 'a'] }],
  retriedOnce: [{ retry: { status: 503, id: null, complete: true }, persisted: [{ id: 'c1', card: 'k', author: 'p', key: 'r' }], added: 1, frames: 1, expected: { card: 'k', author: 'p', key: 'r' } }],
  movesKept: [{ intended: [{ label: 'overlap', actor: 'p', card: 'k', list: 'Done', position: 2000, status: 200, recorded: [{ id: '7', actor: 'p', card: 'k', list: 'Done', position: 2000 }] }], persisted: [{ id: '7', actor: 'p', card: 'k', list: 'Ideas', position: 2000 }] }],
  servedBytes: [[{ file: '/_next/static/a.js', status: 200, digest: 'other', expected: 'da' }]],
  delayedReplies: [{ commit: 50, file: { start: 10, end: 90, status: 200, digest: 'f', expected: 'f', routed: 1 }, rsc: { start: 12, end: 95, status: 200, type: 'text/x-component', digest: 'cut', reference: ['r', 'r'], routed: 1 } }],
  probedAtCadence: [[0, 330, 660, 990].map(at => ({ at, end: at + 320, ok: true })), [{ name: 'warm-up', from: 0, to: 1400 }], { cadence: 100 }],
  cleanBaseline: [[0, 100, 200, 300].map(at => ({ at, end: at + (at === 200 ? 900 : 650), ok: true })), { from: 0, to: 1400 }],
  savedAfterTrigger: [[{ journey: 'a card move', triggered: 10, answered: 80, statuses: [200], rows: 1, saved: -900 }]],
  refreshChoice: [{ before: { offer: false, reloaded: false, modal: false, kept: true, shift: 0 }, newer: { offer: true, reloaded: false, modal: false, kept: true, shift: 0 }, rollback: { offer: true, reloaded: false, modal: false, kept: true, shift: 0 } }],
  serviceWorkerKept: [{ before: { registered: true, scope: 'http://x/plan/addon/', scriptURL: 'http://x/plan/addon/sw.js', digest: 'd1' }, during: { registered: false, scope: 'http://x/plan/addon/', scriptURL: 'http://x/plan/addon/sw.js', digest: 'd1' }, after: { registered: true, scope: 'http://x/plan/addon/', scriptURL: 'http://x/plan/addon/sw.js', digest: 'd1' } }],
  accessRevoked: [[{ what: 'removed Member read', before: 200, after: 200, socketClosed: true }]],
  actorIdentity: [[{ what: 'Agent comment', actual: 'member-1', expected: 'agent-1' }]],
  screenTransfer: [{ gaveBack: true, taken: true, holder: 'human', secondRefused: false }],
  retainedCandidate: [{ elapsedMs: 60000, served: true, retired: true }],
};
// The owners a oneOwner observation is held to (scripts/pair-handoff-verdict.mjs), each delivered once to its owner.
const ownedBy = owners => [owners.flatMap(({ id, owner, prefix, min = 1 }) => (prefix ? Array.from({ length: min }, (_, n) => `${id}${n + 1})`) : [id]).map(one => ({ id: one, owner, destinations: [owner], effects: 1 })))];
// The Owner's socket closed mid-hold (#3527), judged whole: its own broken fixture, apart from the dual claim.
const ownerClosed = [{ ...passing.exclusiveControl[0], ownerClosed: 1006 }];
const argsOf = ({ name, check, owners }, given) => check === 'oneOwner' && owners && given === passing ? ownedBy(owners)
  : name === 'broken fixture: the Owner\'s Screen socket closed between phases' ? ownerClosed : given[check];
/** Every observation a run records, each passing (a broken fixture caught); `exercised` is the same list without the
 * invariants an isolated run cannot exercise, the only way a run could be go. */
const exercised = expectedObservations.filter(({ check }) => check !== 'unexercised');
const complete = (expected = exercised) => ({ format: evidenceFormat, observations: Object.fromEntries(expected.map(observation => [observation.name, observation.fixture ? { check: observation.check, args: argsOf(observation, broken), expect: observation.expect ?? 'fail' } : { check: observation.check, args: argsOf(observation, passing) }])) });

test('continuity: a steady probe passes; an error, a closed connection, a gap or a probe that ran too seldom does not', () => {
  const steady=probe();
  assert.equal(continuity(steady,window,limits).verdict,'pass');
  assert.ok(blindness(steady,window).longestBlind<200);
  const failed=steady.map((sample,index)=>index===40?{...sample,ok:false,status:502}:sample);
  assert.equal(continuity(failed,window,limits).verdict,'fail');
  const closed=steady.map((sample,index)=>index===41?{...sample,closed:true}:sample);
  assert.equal(continuity(closed,window,limits).verdict,'fail');
  // A service gap: three seconds with no answer at all (the gateway paused), no sample failing.
  const gap=steady.filter(sample=>sample.at<4000||sample.at>7000);
  const judged=continuity(gap,window,limits);
  assert.equal(judged.verdict,'fail');
  assert.ok(Number(judged.longestBlind)>=3000);
  // The tail counts: a probe that stopped answering before the window ended left it blind until the end.
  assert.equal(continuity(steady.filter(sample=>sample.at<8000),window,limits).verdict,'fail');
  assert.equal(continuity(steady.filter((_,index)=>index%10===0),window,limits).verdict,'inconclusive');
  // #3652: on cadence means a median gap of at most 1.5 x the cadence asked. Every 150 ms is judged; its broken twin,
  // every 200 ms (2 x, which the rule before, 3 x, took as on cadence), and a one-at-a-time probe at a page's render pace
  // (320 ms) are not, whatever they saw.
  const every=(/** @type {number} */ gap)=>Array.from({length:Math.floor(10000/gap)+1},(_,index)=>({at:index*gap,end:index*gap+10,ok:true,status:200,identity:'A'}));
  assert.equal(continuity(every(150),window,limits).verdict,'pass');
  for(const gap of [200,320]) {
    const judged=continuity(every(gap),window,limits);
    assert.equal(judged.verdict,'inconclusive',`every ${gap} ms`);
    assert.equal(judged.reason,`the probe ran every ${gap} ms, not every 100 ms`);
  }
  assert.equal(continuity([],window,limits).verdict,'inconclusive');
});

test('the probe at its cadence in every window: overlapping requests every 100 ms pass; one request at a time at a render\'s pace fails, naming its window', () => {
  // Answers taking 320 ms, sent every 100 ms: up to four in flight.
  const overlapping=Array.from({length:60},(_,index)=>({at:index*100,end:index*100+320,ok:true}));
  const windows=[{name:'warm-up to recovery',from:0,to:3000},{name:'a failure case',from:3000,to:6000}];
  const judged=probedAtCadence(overlapping,windows,limits);
  assert.equal(judged.verdict,'pass');
  assert.equal(judged.overlap,4);
  assert.equal(overlapIn(overlapping,windows[0]),4);
  // The broken twin: each request sent once the one before it was answered.
  const single=[]; for(let at=0;at<6000;at+=330) single.push({at,end:at+320,ok:true});
  assert.equal(overlapIn(single,windows[0]),1);
  const caughtSingle=probedAtCadence(single,windows,limits);
  assert.equal(caughtSingle.verdict,'fail');
  assert.equal(caughtSingle.reason,'the probe ran every 330 ms in warm-up to recovery, over 1.5 x the 100 ms asked (and 1 more windows)');
  // Off cadence in one window only is still caught, by that window's name.
  const lateWindow=[...overlapping.filter(sample=>sample.at<3000),...single.filter(sample=>sample.at>=3000)];
  assert.match(probedAtCadence(lateWindow,windows,limits).reason,/in a failure case,/);
  assert.equal(probedAtCadence(overlapping.slice(0,2),windows,limits).verdict,'inconclusive');
  assert.equal(probedAtCadence(overlapping,[],limits).verdict,'inconclusive');
});

test('trigger to save: each write saved once after its trigger passes; one timed by another\'s row, saved twice, or acknowledged and never saved fails', () => {
  const moved={journey:'a card move',phase:'baseline',triggered:10,answered:80,statuses:[200],rows:1,saved:41};
  const commented={journey:'a comment through the Plan board gate',phase:'overlap',triggered:500,answered:null,statuses:['lost',201],rows:1,saved:35};
  const refused={journey:'a comment through the Plan board gate',phase:'failure',triggered:900,answered:12,statuses:[502],rows:0,saved:null};
  const judged=savedAfterTrigger([moved,commented,refused]);
  assert.equal(judged.verdict,'pass');
  assert.deepEqual(judged.journeys,{'a card move':{writes:1,refused:0,savedP50:41,savedMax:41},'a comment through the Plan board gate':{writes:1,refused:1,savedP50:35,savedMax:35}});
  const early=savedAfterTrigger([moved,{...commented,saved:-460}]);
  assert.equal(early.verdict,'fail');
  assert.match(early.reason,/saved before they were triggered: each was timed by another write's row/);
  assert.equal(savedAfterTrigger([moved,{...commented,rows:2}]).verdict,'fail');
  assert.match(savedAfterTrigger([{...moved,rows:0,saved:null}]).reason,/acknowledged and never saved/);
  assert.equal(savedAfterTrigger([moved,{...commented,rows:null,saved:null}]).verdict,'inconclusive');
  assert.equal(savedAfterTrigger([moved,{...commented,saved:null}]).verdict,'inconclusive','a row whose time was not read');
  assert.equal(savedAfterTrigger([refused]).verdict,'inconclusive','nothing saved, nothing timed');
  assert.equal(savedAfterTrigger([]).verdict,'inconclusive');
});

test('coherent pairs: one allowed generation with its own assets passes; a mixed pair, a wrong generation or a missing asset fails', () => {
  const allowed=at=>at<5000?['A']:['B'];
  const visits=[{at:1000,identity:'A',assets:[{identity:'A',status:200}]},{at:6000,identity:'B',assets:[{identity:'B',status:200}]}];
  assert.equal(coherentPairs(visits,allowed).verdict,'pass');
  assert.equal(coherentPairs([...visits,{at:7000,identity:'B',assets:[{identity:'A',status:200}]}],allowed).verdict,'fail','mixed pair');
  assert.equal(coherentPairs([...visits,{at:7000,identity:'B',assets:[{identity:null,status:404}]}],allowed).verdict,'fail','asset missing');
  assert.equal(coherentPairs([...visits,{at:7000,identity:'A'}],allowed).verdict,'fail','old generation after the commit');
  assert.equal(coherentPairs([...visits,{at:7000,identity:null}],allowed).verdict,'fail','unknown generation');
  assert.equal(coherentPairs([],allowed).verdict,'inconclusive');
  // A browser visit with no document status is never a pass: its status must come from the document's own response.
  const browser={at:6000,identity:'B',browser:true,status:200,executed:true,failed:[],assets:[{path:'/_next/static/b.js',dplIdentity:'B',status:200,identity:'B',digest:'db',expected:'db'}]};
  assert.equal(coherentPairs([browser],allowed,{browserVisits:1}).verdict,'pass');
  const noStatus={...browser}; delete noStatus.status;
  assert.equal(coherentPairs([noStatus],allowed,{browserVisits:1}).verdict,'inconclusive','a visit with no document status is unread');
  assert.equal(coherentPairs([{...browser,status:null}],allowed,{browserVisits:1}).verdict,'inconclusive','null is no document status');
});

test('exactly once: each effect read back once passes; a lost write or a duplicated one fails', () => {
  const effects=[{key:'comment',count:1},{key:'move',count:1},{key:'agent-event',count:1}];
  assert.equal(exactlyOnce(effects).verdict,'pass');
  assert.equal(exactlyOnce([...effects,{key:'retried comment',count:2}]).verdict,'fail');
  assert.equal(exactlyOnce([...effects,{key:'description',count:0}]).verdict,'fail');
  assert.equal(exactlyOnce([...effects,{key:'unread',count:null}]).verdict,'inconclusive');
});

test('exactly once on the gateway\'s lines keeps up to ten of those that broke it: the path, the build and who answered (#5321)', () => {
  const line=(uri,to)=>({at:1,from:'172.18.0.1',uri,pair:'secret-mark',request:'id',identity:'gB',to});
  const right=line('/_next/static/b.js',['candidate']);
  assert.deepEqual(routedEffect('its file',[right],'candidate'),{key:'its file',count:1});
  assert.deepEqual(routedEffect('its file',[],'candidate'),{key:'its file',count:null});
  const failed=exactlyOnce([routedEffect('its build',[right,line('/api/page-open',['web']),line('/late',['172.18.0.9'])],'candidate')]);
  assert.equal(failed.verdict,'fail');
  assert.deepEqual(failed.lines,[{path:'/api/page-open',build:'gB',answeredBy:['web']},{path:'/late',build:'gB',answeredBy:['another address']}]);
  const many=[1,2].map(n=>routedEffect(`effect ${n}`,Array.from({length:12},(_,at)=>line(`/${n}/${at}`,['web'])),'candidate'));
  assert.equal(many[0].lines.length,10); assert.equal(exactlyOnce(many).lines.length,10);
});

test('a run\'s summary says go or no-go and names each verdict that is not a pass, and exits 0 on a no-go (#5321)', () => {
  const pass={verdict:'pass',reason:'fine'}, fail={verdict:'fail',reason:'4 start-up effects'};
  assert.equal(summaryOf({a:pass}),'The isolated pair handoff proof: go. Every verdict passed.');
  assert.equal(summaryOf({a:pass,b:fail,[separateClaims[0]]:{verdict:'inconclusive',reason:'the same host'}}),
    `The isolated pair handoff proof: no-go. Not passed:\n- b: fail: 4 start-up effects\n- ${separateClaims[0]}: inconclusive: the same host (judged apart)`);
  const dir=mkdtempSync(join(tmpdir(),'pair-summary-'));
  try {
    const file=join(dir,'evidence.json');
    writeFileSync(file,JSON.stringify({format:evidenceFormat,observations:{'Agent events exactly once':{check:'exactlyOnce',args:[[{key:'a Turn',count:0}]]}}}));
    const run=spawnSync(process.execPath,['scripts/pair-handoff-verdict.mjs',file,'--summary'],{encoding:'utf8'});
    assert.equal(run.status,0);
    assert.match(run.stdout,/^The isolated pair handoff proof: no-go\. Not passed:\n/);
    assert.match(run.stdout,/^- Agent events exactly once: fail: 1 lost, 0 duplicated$/m);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('live events: every one once and in order passes; a missing, doubled or reordered event fails', () => {
  assert.equal(liveEvents(['a','b','c'],['a','b','c']).verdict,'pass');
  // #3527: an event the run never caused is kept and fails, never filtered away.
  assert.equal(liveEvents(['a','b','c'],['a','x','b','c']).verdict,'fail');
  assert.equal(liveEvents(['a','b','c'],['a','c']).verdict,'fail');
  assert.equal(liveEvents(['a','b'],['a','b','b']).verdict,'fail');
  assert.equal(liveEvents(['a','b'],['b','a']).verdict,'fail');
  assert.equal(liveEvents([],[]).verdict,'inconclusive');
});

test('no forced navigation, single owners, no candidate effects and unchanged access each catch their broken case', () => {
  assert.equal(noForcedNavigation({opened:'m1',now:'m1'}).verdict,'pass');
  assert.equal(noForcedNavigation({opened:'m1',now:null}).verdict,'inconclusive');
  assert.equal(noForcedNavigation({opened:'m1',now:''}).verdict,'fail');
  const owners={gateway:'g@1',engine:'e@1',worker:'w@1'};
  assert.equal(sameOwners(owners,{...owners}).verdict,'pass');
  assert.equal(sameOwners(owners,{...owners,worker:'w2@2'}).verdict,'fail');
  assert.equal(sameOwners(owners,{...owners,engine:null}).verdict,'inconclusive');
  assert.equal(noCandidateEffects([],20).verdict,'pass');
  assert.equal(noCandidateEffects([{remote:'engine:9119',purpose:'engine'}],20).verdict,'fail');
  assert.equal(noCandidateEffects([],0).verdict,'inconclusive');
  assert.equal(accessUnchanged([{what:'other board',before:404,after:404}]).verdict,'pass');
  assert.equal(accessUnchanged([{what:'other board',before:404,after:200}]).verdict,'fail');
  assert.equal(accessUnchanged([]).verdict,'inconclusive');
});

test('a run is go only when every invariant passed, and a recorded observation is judged again from itself', () => {
  assert.equal(overall({a:{verdict:'pass',reason:''},b:{verdict:'pass',reason:''}}),'go');
  assert.equal(overall({a:{verdict:'pass',reason:''},b:{verdict:'inconclusive',reason:''}}),'inconclusive');
  assert.equal(overall({a:{verdict:'fail',reason:''},b:{verdict:'inconclusive',reason:''}}),'no-go');
  assert.equal(overall({}),'inconclusive');
  // The evidence file holds each check's own observations; a verdict written into it that its observations do not bear
  // out is judged again from them, not trusted.
  const evidence={observations:{owners:{check:'sameOwners',args:[{worker:'w@1'},{worker:'w2@2'}],verdict:'pass'}}};
  assert.equal(judgeAgain(evidence).owners.verdict,'fail');
});

// An invariant the isolated install cannot exercise (no Screen, no queued job) is never read as a pass: it keeps the
// whole verdict from saying go.
test('an unexercised invariant is inconclusive and holds the whole verdict back from go', () => {
  const missing = unexercised('the install runs no Screen');
  assert.equal(missing.verdict, 'inconclusive');
  assert.equal(overall({ continuity: { verdict: 'pass' }, screen: missing }), 'inconclusive');
  assert.equal(overall({ screen: missing, broken: { verdict: 'fail' } }), 'no-go');
});

// The routing gate: a ready, pinned candidate accepted and an unready one or a broken pin refused passes; a refused
// attempt that routed anyway, or an accepted one that did not, fails; an attempt not read is inconclusive.
test('routing gate: each attempt decided as it should be, or the gate failed', () => {
  const control = [{ what: 'ready, pinned', expected: 'accepted', routed: true }, { what: 'unready', expected: 'refused', routed: false }, { what: 'pin broken', expected: 'refused', routed: false }];
  assert.equal(routingGate(control).verdict, 'pass');
  assert.equal(routingGate([...control.slice(0, 2), { what: 'pin broken', expected: 'refused', routed: true }]).verdict, 'fail');
  assert.equal(routingGate([{ what: 'unready', expected: 'refused', routed: null }]).verdict, 'inconclusive');
  assert.equal(routingGate([]).verdict, 'inconclusive');
});

// A broken fixture passes when its check caught it and fails when it went through, so a caught negative never makes a
// run no-go and a missed one always does; the area's --fixtures gate names every missed one.
test('broken fixtures: caught is a pass, missed is a fail, and a run names the missed ones', () => {
  assert.equal(caught(exactlyOnce([{ key: 'doubled', count: 2 }])).verdict, 'pass');
  assert.equal(caught(exactlyOnce([{ key: 'doubled', count: 1 }])).verdict, 'fail');
  assert.equal(caught(exactlyOnce([{ key: 'unread', count: null }])).verdict, 'inconclusive');
  assert.equal(caught(continuity([{ at: 0, ok: true }, { at: 100, ok: false }, { at: 200, ok: false }, { at: 300, ok: true }], { from: 0, to: 300 }, { cadence: 100, blindLimit: 2000 })).longestBlind, 300, 'what the check saw stays with the verdict');
  const evidence = complete();
  evidence.observations['broken fixture: lost write (a rewind)'].args = [[{ key: 'kept anyway', count: 1 }]];
  assert.deepEqual(missedFixtures(evidence), ['broken fixture: lost write (a rewind)']);
  assert.equal(overall(judgeAgain(evidence, exercised)), 'no-go');
  evidence.observations['broken fixture: lost write (a rewind)'].args = [[{ key: 'rewound', count: 0 }]];
  assert.deepEqual(missedFixtures(evidence), []);
  assert.equal(overall(judgeAgain(evidence, exercised)), 'go', 'every control passed and every fixture caught');
});

// A board stream that delivered every move but closed inside its window fails; one that closed after it does not.
// A run an error cut short is inconclusive however well its recorded observations went, so it is never go.
test('a stream closed inside its window fails, and a run cut short is never go', () => {
  const window = { from: 1000, to: 9000 };
  assert.equal(liveEvents(['a', 'b'], ['a', 'b'], { closedAt: 5000, window }).verdict, 'fail');
  assert.equal(liveEvents(['a', 'b'], ['a', 'b'], { closedAt: 9500, window }).verdict, 'pass');
  assert.equal(liveEvents(['a', 'b'], ['a', 'b'], { closedAt: null, window }).verdict, 'pass');
  const partial = complete();
  partial.observations['the run reached its end'].args = [false];
  assert.equal(overall(judgeAgain(partial, exercised)), 'inconclusive');
  partial.observations['the run reached its end'].args = [true];
  assert.equal(overall(judgeAgain(partial, exercised)), 'go');
  partial.observations['the run reached its end'].args = [false];
  partial.observations['one worker, never a second'].args = [{ worker: 'w@1' }, { worker: 'w@2' }];
  assert.equal(overall(judgeAgain(partial, exercised)), 'no-go', 'a failure partial evidence already proves stays no-go');
});

// A failure seen is never hidden: an outage in a sparse window, a duplicate beside an unread effect. A move that never
// happened, and a read that errored instead of denying, prove nothing, so they are inconclusive, not passes.
test('a seen failure is never hidden, and what was not exercised is never a pass', () => {
  const sparse = [{ at: 0, end: 50, ok: true }, { at: 900, end: 950, ok: false, status: 502 }];
  assert.equal(continuity(sparse, { from: 0, to: 1000 }, { cadence: 100, blindLimit: 2000 }).verdict, 'fail');
  assert.equal(continuity(sparse.slice(0, 1), { from: 0, to: 1000 }, { cadence: 100, blindLimit: 2000 }).verdict, 'inconclusive');
  const mixed = exactlyOnce([{ key: 'comment', count: 2 }, { key: 'move', count: null }]);
  assert.equal(mixed.verdict, 'fail');
  assert.deepEqual(mixed.unread, ['move']);
  assert.equal(noForcedNavigation({ opened: 'm', now: 'm', moved: false }).verdict, 'inconclusive');
  assert.equal(noForcedNavigation({ opened: 'm', now: 'm', moved: true }).verdict, 'pass');
  assert.equal(accessUnchanged([{ what: 'private board', before: 404, after: 500 }]).verdict, 'inconclusive');
  assert.equal(accessUnchanged([{ what: 'private board', before: 404, after: 404 }]).verdict, 'pass');
  assert.equal(accessUnchanged([{ what: 'private board', before: 404, after: 200 }]).verdict, 'fail');
});

// Replay never passes evidence with an observation left out: each one a run records is required by name and check,
// so removing any single one, a broken fixture or an unexercised invariant included, is inconclusive and named, and a
// failure the file does hold stays no-go. A real run is never go, since three invariants cannot be exercised in
// isolation.
test('replay requires every observation a run records, each by name and check', () => {
  assert.equal(overall(judgeAgain(complete(), exercised)), 'go');
  // #3523: the Screen, the callback and the job, timer and mail owners are exercised now, so no invariant a run records
  // is left unexercised.
  assert.deepEqual(expectedObservations.filter(({ check }) => check === 'unexercised'), []);
  // An unexercised invariant a run does record is still read again as inconclusive, never a pass, so a run holding
  // one is never go.
  const withUnexercised = complete();
  withUnexercised.observations['an invariant this install cannot exercise'] = { check: 'unexercised', args: ['no such part here'] };
  const replayed = judgeAgain(withUnexercised, [...exercised, { name: 'an invariant this install cannot exercise', check: 'unexercised' }]);
  assert.equal(replayed['an invariant this install cannot exercise'].verdict, 'inconclusive');
  assert.equal(overall(replayed), 'inconclusive');
  for (const { name } of expectedObservations) {
    const evidence = complete(expectedObservations);
    delete evidence.observations[name];
    const verdicts = judgeAgain(evidence);
    assert.equal(verdicts[`missing: ${name}`]?.verdict, 'inconclusive', name);
    // A claim judged on its own (#3755) missing is inconclusive for that claim alone; every other one keeps the run from go.
    if (separateClaims.includes(name)) { assert.equal(overall(verdicts), 'go', name); continue; }
    assert.notEqual(overall(verdicts), 'go', name);
    if (name !== 'one worker, never a second') {
      evidence.observations['one worker, never a second'].args = [{ workers: '1' }, { workers: '2' }];
      assert.equal(overall(judgeAgain(evidence)), 'no-go', `${name}: a recorded failure stays no-go`);
    }
  }
  const relabelled = complete(expectedObservations);
  delete relabelled.observations['broken fixture: duplicate effect'].expect;
  assert.equal(judgeAgain(relabelled)['missing: broken fixture: duplicate effect'].verdict, 'inconclusive', 'a fixture recorded as a control does not count');
  assert.equal(overall(judgeAgain({ observations: { 'one worker, never a second': { check: 'sameOwners', args: [{ workers: '1' }, { workers: '2' }] } } })), 'no-go');
  assert.equal(overall(judgeAgain({})), 'inconclusive');
});

// The expected list is the one the run records: every name scripts/check-install-pair-handoff.mjs passes to observe or
// brokenFixture, its continuity windows over every journey it probes, and nothing else.
test('the expected observations are exactly the ones the run records', () => {
  const driver = readFileSync(new URL('../scripts/check-install-pair-handoff.mjs', import.meta.url), 'utf8');
  // Each journey the probes' thread asks (scripts/pair-probes.mjs, #3687) is named in its list.
  const probed = [...driver.matchAll(/\{name:'([^']+)',path:/g)].map(([, name]) => name);
  assert.deepEqual(probed, journeys);
  // A name as the string it is: an escaped quote (`tab\'s`) read as the quote.
  const literal = (call, prefix = '') => [...driver.matchAll(new RegExp(`\\b${call}\\('((?:[^'\\\\]|\\\\.)*)'`, 'g'))].map(([, name]) => prefix + name.replace(/\\(.)/g, '$1'));
  // A template name over every journey it names (`${name}`), every failed candidate's case (`${label}`, #3526) and the
  // cases where the candidate acknowledged a write first (`${ackLabel}`).
  const over = (names, field, values) => names.flatMap(name => name.includes(field) ? values.map(value => name.replace(field, value)) : [name]);
  const perJourney = (call, prefix = '') => [...driver.matchAll(new RegExp(`\\b${call}\\(\`([^\`]*)\``, 'g'))].flatMap(([, name]) =>
    over(over(over(over([name], '${name}', journeys), '${label}', failureCases), '${ackLabel}', failureCases.filter(label => label.endsWith('after an acknowledged write'))), '${heldLabel}', heldCases).map(one => prefix + one));
  const recorded = new Set([...literal('observe'), ...perJourney('observe'), ...literal('brokenFixture', 'broken fixture: '), ...perJourney('brokenFixture', 'broken fixture: '), ...literal('heldBackControl')]);
  assert.deepEqual([...recorded].sort(), expectedObservations.map(({ name }) => name).sort());
});

test('the baseline gate: A alone under the probes within 700 ms is clean; one wait over it, a failed answer or too few samples is not, and that probe\'s continuity is judged neither pass nor fail', () => {
  assert.equal(baselineLimit, 700);
  const steady = (wait, extra = {}) => Array.from({ length: 20 }, (_, index) => ({ at: index * 100, end: index * 100 + wait, ok: true, ...extra }));
  const window = { from: 0, to: 3000 };
  assert.equal(cleanBaseline(steady(700), window).verdict, 'pass');
  const dirty = steady(120).map((sample, index) => index === 10 ? { ...sample, end: sample.at + 760 } : sample);
  assert.match(cleanBaseline(dirty, window).reason, /^A alone waited 760 ms for an answer under the probes, over 700 ms: the probes load the host$/);
  assert.equal(cleanBaseline(dirty, window).verdict, 'fail');
  assert.equal(cleanBaseline(steady(120).map((sample, index) => index === 3 ? { ...sample, ok: false, status: 502 } : sample), window).verdict, 'fail');
  assert.equal(cleanBaseline(steady(120).slice(0, 2), window).verdict, 'inconclusive');
  // judgeAgain: a probe with a dirty gate has its continuity windows inconclusive, a failure among them included; a clean
  // gate leaves them as judged; evidence with no gate leaves them as judged and reports the gate missing.
  const slow = steady(120).map((sample, index) => index === 5 ? { ...sample, end: sample.at + 2200 } : sample);
  const evidence = gate => ({ format: evidenceFormat, journeys: { 'member page': slow }, observations: {
    'continuity: member page, warm-up to recovery': { check: 'continuity', args: [{ journey: 'member page' }, window, { cadence: 100, blindLimit: 2000 }] },
    'continuity: signed-out page, warm-up to recovery': { check: 'continuity', args: [steady(120), window, { cadence: 100, blindLimit: 2000 }] },
    ...(gate ? { 'baseline: member page, A alone under the probes': { check: 'cleanBaseline', args: [gate, window] } } : {}) } });
  const judgedDirty = judgeAgain(evidence(dirty));
  assert.equal(judgedDirty['continuity: member page, warm-up to recovery'].verdict, 'inconclusive');
  assert.match(judgedDirty['continuity: member page, warm-up to recovery'].reason, /^baseline not clean: A alone waited 760 ms/);
  assert.equal(judgedDirty['continuity: signed-out page, warm-up to recovery'].verdict, 'pass', 'another probe\'s gate is its own');
  assert.equal(judgedDirty['baseline: member page, A alone under the probes'].verdict, 'fail', 'a dirty baseline never lets a run go');
  assert.equal(judgeAgain(evidence(steady(120)))['continuity: member page, warm-up to recovery'].verdict, 'fail');
  const ungated = judgeAgain(evidence(null));
  assert.equal(ungated['continuity: member page, warm-up to recovery'].verdict, 'fail');
  assert.equal(ungated['missing: baseline: member page, A alone under the probes'].verdict, 'inconclusive');
});


// #3760: the old tab's RSC page alternates between two states 48 bytes apart (run 50509558944: 41946 and 41898 bytes),
// so the reference is the first two reads in a row that agree, and the delayed read's twin cut in half is still caught.
test('a page alternating between two states still gives a fixed reference, and the cut RSC read is caught', () => {
  assert.deepEqual(fixedReference(['d1', 'd2', 'd3'], [41946, 41898, 41898]), { digest: null, size: 41898 });
  assert.deepEqual(fixedReference(['d1', 'd2', 'd2'], [41946, 41898, 41898]), { digest: 'd2', size: 41898 });
  assert.deepEqual(fixedReference(['d1', 'd2', 'd3', 'd4', 'd5'], [41946, 41898, 41946, 41898, 41946]), { digest: null, size: null });
  assert.deepEqual(fixedReference(['r', 'r'], undefined), { digest: 'r', size: null }, 'evidence from before sizes were recorded');
  const file = { start: 10, end: 90, status: 200, digest: 'f', expected: 'f', routed: 1 };
  const rsc = { start: 12, end: 95, status: 200, type: 'text/x-component', digest: 'd4', size: 41898, names: 'A', reference: ['d1', 'd2', 'd3'], referenceSizes: [41946, 41898, 41898], routed: 1 };
  assert.equal(delayedReplies({ commit: 50, file, rsc }).verdict, 'pass');
  const cut = delayedReplies({ commit: 50, file, rsc: { ...rsc, digest: 'd4-cut', size: Math.floor(rsc.size / 2) } });
  assert.equal(cut.verdict, 'fail', 'the cut twin is caught');
  assert.match(cut.reason, /20949 bytes, not A's whole 41898/);
  // Two reads only, on both states, as before: still no fixed reference, and the twin could not be told.
  assert.equal(delayedReplies({ commit: 50, file, rsc: { ...rsc, digest: 'd4-cut', size: 20949, reference: ['d1', 'd2'], referenceSizes: [41946, 41898] } }).verdict, 'inconclusive');
});

// #3755: where the browser and probes ran is a claim judged on its own. A run with them on the install's own host is
// inconclusive for that claim alone: the run's own verdict is its journeys', as before; and each control is held back.
test('the placement is judged on its own: on the install\'s own host it is inconclusive, and the run is still judged by its journeys', () => {
  const evidence = complete();
  const sameHost = { install: { boot: '8cf8f245-bcc4-4817-bee4-59d9a3071f05' }, driver: { boot: '8cf8f245-bcc4-4817-bee4-59d9a3071f05' }, clock: null };
  evidence.observations['placement: the browser and probes on another host than the install'].args = [sameHost];
  const verdicts = judgeAgain(evidence, exercised);
  assert.equal(verdicts['placement: the browser and probes on another host than the install'].verdict, 'inconclusive');
  assert.equal(overall(verdicts), 'go', 'every journey and control passed: the placement claim alone is inconclusive');
  assert.ok(separateClaims.includes('placement: the browser and probes on another host than the install'));
  // A control that passes is a check that no longer holds back: the fixtures say so.
  evidence.observations['placement control: the browser and probes on the install\'s own host'].args = [{ ...sameHost, driver: { boot: '0f1e2d3c-4b5a-4968-8776-655443322110' }, clock: { start: { offset: 0, trip: 0 }, end: { offset: 0, trip: 0 } } }];
  assert.deepEqual(missedFixtures(evidence), ['placement control: the browser and probes on the install\'s own host']);
  assert.equal(heldBack({ verdict: 'pass', reason: 'separate' }).verdict, 'fail');
  assert.equal(heldBack({ verdict: 'inconclusive', reason: 'same host' }).verdict, 'pass');
});
