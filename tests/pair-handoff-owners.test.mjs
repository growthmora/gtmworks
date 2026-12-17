import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caught, distinctBuilds, exclusiveControl, judgeAgain, noExposure, oneOwner, overall, quietStartup, refusedRequests } from '../scripts/pair-handoff-verdict.mjs';

// #3523 and #3525: the checks the pair handoff proof judges its owners and its open tabs by, each with a passing
// control, the broken counterexample it catches, and a missing observation it never reads as a pass.

test('a quiet start passes; a connection, a request or a write at start fails; a start not sampled is inconclusive', () => {
  const reads = [{ at: 30, what: 'GET /c/<slug>/home', method: 'GET' }];
  assert.equal(quietStartup({ sampled: 80, effects: [], privateReads: reads }).verdict, 'pass');
  assert.equal(quietStartup({ sampled: 80, effects: [{ at: 4, what: 'gtmworks-engine-first:9119', kind: 'connection' }] }).verdict, 'fail', 'a resumed Turn\'s socket');
  assert.equal(quietStartup({ sampled: 80, effects: [{ at: 4, what: 'POST /rest/v1/rpc/x', kind: 'request' }] }).verdict, 'fail', 'a write at start');
  assert.equal(quietStartup({ sampled: 80, effects: [], privateReads: [{ at: 30, what: 'PATCH /rest/v1/people', method: 'PATCH' }] }).verdict, 'fail', 'a private check that wrote');
  assert.equal(quietStartup({ sampled: 0, effects: [] }).verdict, 'inconclusive', 'missing observation');
  assert.equal(caught(quietStartup({ sampled: 80, effects: [{ at: 4, what: 'gtmworks-engine-first:9119', kind: 'connection' }] })).verdict, 'pass');
});

test('one owner per identifier passes; a dual delivery, a misrouted one, a duplicate or a lost effect fails; an unobserved one is inconclusive', () => {
  const control = [{ id: 'turn-1', owner: 'web', destinations: ['web'], effects: 1 }, { id: 'job-1', owner: 'worker', destinations: ['worker'], effects: 1 }];
  assert.equal(oneOwner(control).verdict, 'pass');
  assert.equal(oneOwner([...control, { id: 'callback-1', owner: 'web', destinations: ['web', 'second owner'], effects: 1 }]).verdict, 'fail', 'dual delivery');
  assert.equal(oneOwner([...control, { id: 'callback-2', owner: 'web', destinations: ['page'], effects: 0 }]).verdict, 'fail', 'routed to the page process');
  assert.equal(oneOwner([...control, { id: 'mail-1', owner: 'plan-board', destinations: ['plan-board'], effects: 2 }]).verdict, 'fail', 'dual effect');
  assert.equal(oneOwner([...control, { id: 'job-2', owner: 'worker', destinations: ['worker'], effects: 0 }]).verdict, 'fail', 'reached its owner, its effect lost');
  assert.equal(oneOwner([...control, { id: 'timer-1', owner: 'worker', destinations: [], effects: null }]).verdict, 'inconclusive', 'missing observation');
  assert.equal(oneOwner([]).verdict, 'inconclusive');
  assert.equal(oneOwner([...control, { id: 'callback-3', owner: 'web', destinations: ['web'], effects: NaN }]).verdict, 'inconclusive', 'a count that failed to read');
  assert.equal(oneOwner([...control, { id: 'callback-4', owner: 'web', destinations: ['web'], effects: 0.5 }]).verdict, 'inconclusive', 'no whole count');
});

test('exclusive Screen control: one holder, a refused second claim and the page process refusing pass; two holders or a socket on the page process fail; a claim not seen is inconclusive', () => {
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'refused', lease: 'human', pageProcess: 421 }).verdict, 'pass');
  assert.equal(exclusiveControl({ holders: ['Owner', 'Member'], secondClaim: 'granted', lease: 'human' }).verdict, 'fail', 'dual claim');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'granted', lease: 'human', pageProcess: 421 }).verdict, 'fail');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'refused', lease: 'human', pageProcess: 101 }).verdict, 'fail', 'a Screen socket opened on the page process');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'refused', lease: 'human', pageProcess: null }).verdict, 'inconclusive', 'the page process\'s answer unread');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: null, lease: 'human', pageProcess: 421 }).verdict, 'inconclusive', 'missing observation');
  assert.equal(exclusiveControl({ holders: [], secondClaim: 'refused', lease: null, pageProcess: 421 }).verdict, 'inconclusive');
});

test('build identities: distinct ones pass; a shared or a missing one fails; one build alone decides nothing', () => {
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }, { name: 'A again', identity: 'g2' }, { name: 'B', identity: 'g3' }]).verdict, 'pass');
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }, { name: 'A again', identity: 'g1' }]).verdict, 'fail');
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }, { name: 'B', identity: null }]).verdict, 'fail');
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }]).verdict, 'inconclusive');
});

test('no key exposed: places read and clean pass; a found key fails; a place not read is inconclusive', () => {
  assert.equal(noExposure([{ place: 'client files', found: false }, { place: 'logs', found: false }]).verdict, 'pass');
  assert.equal(noExposure([{ place: 'client files', found: false }, { place: 'image metadata', found: true }]).verdict, 'fail');
  assert.equal(noExposure([{ place: 'client files', found: false }, { place: 'logs', found: null }]).verdict, 'inconclusive');
  assert.equal(noExposure([]).verdict, 'inconclusive');
});

test('fail closed: refused requests pass; one answered by another build fails; an error is inconclusive', () => {
  assert.equal(refusedRequests([{ what: 'unknown identity', status: 421 }, { what: 'retired build', status: 421 }]).verdict, 'pass');
  assert.equal(refusedRequests([{ what: 'unknown identity', status: 200 }]).verdict, 'fail');
  assert.equal(refusedRequests([{ what: 'unknown identity', status: 'ECONNRESET' }]).verdict, 'inconclusive');
  assert.equal(refusedRequests([]).verdict, 'inconclusive');
});

test('replay judges the new checks again from their observations, and a caught broken one is no reason for no-go', () => {
  const evidence = { observations: {
    owners: { check: 'oneOwner', args: [[{ id: 'callback-1', owner: 'web', destinations: ['web'], effects: 1 }]] },
    'broken fixture: dual': { check: 'oneOwner', args: [[{ id: 'callback-1', owner: 'web', destinations: ['web', 'second owner'], effects: 1 }]], expect: 'fail' },
  } };
  const verdicts = judgeAgain(evidence, []);
  assert.equal(verdicts.owners.verdict, 'pass');
  assert.equal(verdicts['broken fixture: dual'].verdict, 'pass');
  assert.equal(overall(verdicts), 'go');
});

// #3532: the pair proof's scoring on its own evidence, each mismatch a negative control on the actual scoring path
// (scripts/pair-handoff-verdict.mjs, which scripts/check-install-pair-handoff.mjs scores with), beside its positive control.
// Scorer evidence only: synthetic answers and gateway lines, no install.
const scoring = await import('../scripts/pair-handoff-verdict.mjs');
const { acknowledgedWrite, connectionGraceMs, exactlyOnce: once, liveReadCarried, ownerReadDuring, privateStartup, routedTo, withRequests, evidenceFormat, destinationsOf, expectedObservations } = scoring;

test('a tab\'s request is credited only by its own gateway line: a neighbour\'s route never stands in for it (#3532)', () => {
  const line = (request, to) => ({ request, to });
  assert.equal(routedTo([line('r1', ['candidate'])], 'candidate'), 1, 'its own line, on B');
  assert.equal(routedTo([line('r1', ['web'])], 'candidate'), 0, 'a known wrong route fails');
  assert.equal(routedTo([line('r1', null)], 'candidate'), null, 'the gateway named no destination (`-`)');
  assert.equal(routedTo([], 'candidate'), null, 'no line of it');
  assert.equal(routedTo([line('r1', ['candidate', 'web'])], 'candidate'), 0, 'tried B, then answered by A');
  // Two reads, each 200 and named B: judged one by one, never by the set of their destinations.
  const reads = (to1, to2) => once([{ key: 'read 1', count: routedTo([line('r1', to1)], 'candidate') }, { key: 'read 2', count: routedTo([line('r2', to2)], 'candidate') }]).verdict;
  assert.equal(reads(['candidate'], ['candidate']), 'pass');
  assert.equal(reads(['candidate'], ['web']), 'fail');
  assert.equal(reads(null, null), 'inconclusive');
  assert.equal(reads(['candidate'], null), 'inconclusive', 'B plus an unknown destination: no pass from its neighbour');
  // The same through oneOwner: an unnamed destination is kept, so it is not observed rather than dropped.
  assert.deepEqual(destinationsOf([line('r1', ['web']), line('r2', null)]), ['web', null]);
  assert.equal(oneOwner([{ id: 'old tab RSC', owner: 'web', destinations: ['web', null], effects: 1 }]).verdict, 'inconclusive');
  assert.equal(oneOwner([{ id: 'old tab RSC', owner: 'web', destinations: ['candidate', null], effects: 1 }]).verdict, 'fail', 'a known wrong route still fails beside an unknown one');
});

test('a write counts as acknowledged only from its one successful answer, routed to its owner, with the effect stored (#3532)', () => {
  const lines = [{ request: 'r1', to: ['candidate'] }];
  const press = over => acknowledgedWrite({ answers: [{ status: 200, request: 'r1', complete: true }], stored: true, lines, owner: 'candidate', ...over });
  assert.equal(press({}), 1, 'a 200 and the stored change');
  assert.equal(press({ kept: true }), 1, 'and still there after rollback');
  assert.equal(press({ kept: false }), 0, 'lost after rollback');
  assert.equal(press({ stored: false }), null, 'a 200 with nothing read back stored: not proved either way');
  assert.equal(press({ answers: [{ status: 500, request: 'r1' }] }), 0, 'refused, yet stored: a contradiction');
  assert.equal(press({ answers: [{ status: 500, request: 'r1' }], stored: false }), null, 'refused and not stored: nothing was acknowledged');
  assert.equal(press({ answers: [] }), null, 'the connection dropped after storage, no answer at all: a lost acknowledgement, not one');
  assert.equal(press({ answers: [{ error: 'Timeout' }] }), null, 'a press that never got an answer');
  assert.equal(press({ answers: [{ status: 200, request: 'r1', notFound: '1', complete: true }] }), 0, 'an action the build did not know, yet stored');
  assert.equal(press({ answers: [{ status: 200, request: 'r1', complete: true }, { status: 200, request: 'r2', complete: true }] }), 2, 'two writes for one press');
  assert.equal(press({ lines: [{ request: 'r1', to: ['web'] }] }), 0, 'answered by A, not B');
  assert.equal(press({ lines: [{ request: 'r1', to: null }] }), null, 'the gateway named no destination');
  assert.equal(press({ lines: [{ request: 'other', to: ['candidate'] }] }), null, 'another request\'s line on B proves nothing of this one');
  assert.equal(press({ answers: [{ status: 200, request: null, complete: true }] }), null, 'an answer with no id of its request');
  assert.equal(acknowledgedWrite({ answers: [{ status: 200, request: 'r1', complete: true }], stored: true, lines: [] }), 1, 'with no owner given the route is not judged');
  // As the observation judges them: a refusal with storage fails, a lost acknowledgement stays inconclusive.
  assert.equal(once([{ key: 'ack', count: press({}) }]).verdict, 'pass');
  assert.equal(once([{ key: 'ack', count: press({ answers: [{ status: 500, request: 'r1' }] }) }]).verdict, 'fail');
  assert.equal(once([{ key: 'ack', count: press({ answers: [] }) }]).verdict, 'inconclusive');
  assert.equal(once([{ key: 'ack', count: press({ stored: false }) }]).verdict, 'inconclusive');
});

test('a write answered by the wrong process fails even when nothing was read back stored (#3561)', () => {
  const press = (to, stored) => acknowledgedWrite({ answers: [{ status: 200, request: 'r1', complete: true }], stored, lines: [{ request: 'r1', to }], owner: 'candidate' });
  assert.equal(press(['web'], false), 0, 'a known wrong route is judged before the stored check');
  assert.equal(press(['candidate', 'web'], false), 0, 'tried B, then answered by A, nothing stored');
  assert.equal(press(['candidate'], false), null, 'its own route, nothing stored: not proved either way');
  assert.equal(press(null, false), null, 'no destination and nothing stored');
  assert.equal(once([{ key: 'ack', count: press(['web'], false) }]).verdict, 'fail');
});

test('a page drawn by B is credited as read from the owner only by B\'s own owner read during that render (#3561)', () => {
  const read = (over = {}) => ({ at: 150, from: 'candidate', uri: '/api/open-turns', status: 200, to: ['web'], render: 'measured', ...over });
  const during = lines => ownerReadDuring(lines, { owner: 'web', render: 'measured' });
  assert.equal(during([read()]), 1, 'B asked the owner, through the gateway, while the page was drawn');
  assert.equal(during([]), 0, 'no owner read: a Routine or the database drew the Agent working, not the owner');
  assert.equal(during([read({ render: null, from: 'harness' })]), 0, 'the run\'s own question to the owner is not B\'s read');
  assert.equal(during([read({ uri: '/api/health' })]), 0, 'another route');
  assert.equal(during([read({ status: 403 })]), 0, 'refused by the owner');
  assert.equal(during([read(), read({ status: 502 })]), 0, 'one read of the render failed');
  assert.equal(during([read({ to: ['candidate'] })]), 0, 'answered by B itself');
  assert.equal(during([read({ to: null })]), null, 'the gateway named no destination');
  // Evidence of the format before this correlation certifies nothing of the observation.
  const name = 'a page drawn by B draws an Agent mid-Turn working, read from the owner';
  const expected = expectedObservations.filter(found => found.name === name);
  assert.equal(expected[0].defined, 3591);
  const drawn = { check: 'exactlyOnce', args: [[{ key: 'drawn', count: 1 }]] };
  assert.equal(judgeAgain({ format: 3532, observations: { [name]: drawn } }, expected)[name].verdict, 'inconclusive');
  assert.equal(judgeAgain({ format: 3615, observations: { [name]: drawn } }, expected)[name].verdict, 'inconclusive', 'the window\'s correlation, before the render\'s own id');
  assert.equal(judgeAgain({ format: evidenceFormat, observations: { [name]: drawn } }, expected)[name].verdict, 'pass');
});

test('the owner read is matched by its render\'s own id: the member-page probe\'s reads on B in the same moment never stand in for it (#3591)', () => {
  const read = (render, over = {}) => ({ at: 150, from: 'candidate', uri: '/api/open-turns', status: 200, to: ['web'], render, ...over });
  const during = lines => ownerReadDuring(lines, { owner: 'web', render: 'measured' });
  assert.equal(during([read('probe')]), 0, 'only the probe\'s read succeeded inside the window, the measured render made none');
  assert.equal(during([read('measured'), read('probe', { status: 503 })]), 1, 'the probe\'s failed read does not fail the measured render\'s own');
  assert.equal(during([read('measured'), read('probe', { to: ['candidate'] })]), 1, 'nor does the probe\'s wrong route');
  assert.equal(during([read('measured', { at: 99 }), read('probe', { at: 201 })]), 1, 'its own read is its own whatever its time');
  assert.equal(during([read('probe', { at: 201 })]), 0, 'the probe\'s read alone, after the render');
  assert.equal(during([read(null)]), 0, 'a read that carried no render id is no render\'s');
  assert.equal(ownerReadDuring([read('measured')], { owner: 'web', render: null }), null, 'a render whose own id was not read is not observed');
});

test('a private check\'s one-answer Engine call passes; a socket held past the check, or a connection outside every check, is an effect (#3591)', () => {
  const window = { wallFrom: 1000, wallTo: 2000 };
  const connection = (from, gone, what = 'out gtmworks-engine-first:9119') => ({ at: 1, kind: 'connection', what, from, to: gone === null ? from : gone - 250, gone });
  const pages = ['home', 'account'].map(page => ({ page, status: 200, location: null, build: 'B', signedIn: true, signInForm: false }));
  const judged = connections => privateStartup({ ...withRequests({ sampled: 4, ready: 10, unread: [], effects: [], connections, requests: [] }, [window], { from: 0, to: 30000 }), pages });
  assert.equal(judged([connection(1200, 1500)]).verdict, 'pass', 'opened and closed inside the check: a call of one answer');
  assert.equal(judged([connection(1900, 2000 + connectionGraceMs)]).verdict, 'pass', 'an idle pooled connection of that call, closed within the grace');
  assert.equal(judged([connection(1200, 2001 + connectionGraceMs)]).verdict, 'fail', 'a socket held past the check');
  assert.equal(judged([connection(1200, 25000)]).verdict, 'fail', 'a Turn\'s socket opened during the check and still held');
  assert.equal(judged([connection(500, 1500)]).verdict, 'fail', 'opened before the check');
  assert.equal(judged([connection(2500, 2600)]).verdict, 'fail', 'opened after the check');
  assert.equal(judged([connection(1200, 1500, 'in rest:3000')]).verdict, 'fail', 'an inbound connection is no call the check made');
  assert.equal(judged([connection(1200, 1500, 'out rest:3000')]).verdict, 'fail', 'a connection to the database API is no Engine call');
  assert.equal(judged([connection(1200, null)]).verdict, 'fail', 'seen once inside the check, its later polls failed: never seen gone, not proved closed');
  assert.equal(judged([connection(1200, 1500), connection(2500, 2600)]).verdict, 'fail', 'a one-answer call beside a connection outside the check');
  // The same connection at any other start, where no check ran, is an effect.
  const start = withRequests({ sampled: 4, ready: 10, unread: [], effects: [], connections: [connection(1200, 1500)], requests: [] }, [], { from: 0, to: 30000 });
  assert.equal(quietStartup(start).verdict, 'fail', 'a connection outside any check');
  assert.deepEqual(withRequests({ sampled: 4, ready: 10, unread: [], effects: [], connections: [connection(1200, 1500)], requests: [] }, [window], { from: 0, to: 30000 }).privateReads,
    [{ at: 1, what: 'out gtmworks-engine-first:9119', method: 'CALL' }], 'kept among the check\'s own reads, never dropped');
});

test('the live read proves the held Turn only by a line naming its own send key (#3532)', () => {
  const key = 'send-held';
  const read = lines => ({ status: 200, lines });
  assert.equal(liveReadCarried(read([{ kind: 'run', key }, { kind: 'beat', key: null }]), key), 1, 'an early view of the held Turn, before the model replied');
  assert.equal(liveReadCarried(read([{ kind: 'end:none', key: null }]), key), 0, 'no Turn');
  assert.equal(liveReadCarried(read([{ kind: 'shelf', key: null }, { kind: 'end:none', key: null }]), key), 0, 'a chat record\'s shelf is not the Turn');
  assert.equal(liveReadCarried(read([{ kind: 'run', key: 'another send' }]), key), 0, 'another Turn');
  assert.equal(liveReadCarried(read([{ kind: 'shelf', key }]), key), 0, 'a shelf line is never the Turn');
  assert.equal(liveReadCarried({ status: 500, lines: [{ kind: 'run', key }] }, key), 0);
  assert.equal(oneOwner([{ id: 'live read', owner: 'web', destinations: ['web'], effects: liveReadCarried(read([{ kind: 'shelf', key: null }, { kind: 'end:none', key: null }]), key) }]).verdict, 'fail');
});

test('the private signed-in checks pass only when Home and Account were each reached signed in on the candidate (#3532)', () => {
  const page = (name, over = {}) => ({ page: name, status: 200, location: null, build: 'B', signedIn: true, signInForm: false, ...over });
  const quiet = { sampled: 4, ready: 10, unread: [], effects: [], privateReads: [{ at: 1, what: 'GET /rest/v1/people', method: 'GET' }] };
  const judged = (pages, over = {}) => privateStartup({ ...quiet, pages, ...over }).verdict;
  assert.equal(judged([page('home'), page('account')]), 'pass', 'the authenticated pair');
  for (const [why, account] of [['403 B', { status: 403 }], ['500 B', { status: 500 }], ['200 A', { build: 'A' }], ['a redirect to sign in', { status: 302, location: '/sign-in', build: null, signedIn: false }],
    ['a signed-out 200 on the same path', { signedIn: false, signInForm: true }], ['Account answering Home', { signedIn: false }], ['a page naming both builds', { build: 'mixed' }]]) {
    assert.equal(judged([page('home'), page('account', account)]), 'fail', why);
  }
  assert.equal(judged([page('home', { signedIn: false, signInForm: true }), page('account', { signedIn: false, signInForm: true })]), 'fail', 'both pages a sign-in page');
  assert.equal(judged([page('home')]), 'inconclusive', 'a missing page result');
  assert.equal(judged([page('home'), page('account', { status: null, build: null, signedIn: null, signInForm: null })]), 'inconclusive', 'a result that could not be read');
  assert.equal(judged([page('home'), page('account', { build: null })]), 'inconclusive', 'a page naming no build');
  assert.equal(judged([page('home'), page('account'), page('account')]), 'fail', 'a page checked twice');
  assert.equal(judged([]), 'inconclusive', 'no visit at all');
  // Missing coverage never hides a recorded effect: contradictions first, then what was not observed.
  assert.equal(judged([page('home'), page('account')], { sampled: 0 }), 'inconclusive', 'no sample alone');
  assert.equal(judged([], { sampled: 0, privateReads: [{ at: 1, what: 'PATCH /rest/v1/people', method: 'PATCH' }] }), 'fail', 'a recorded PATCH with no sample');
  assert.equal(judged([], { sampled: 0, effects: [{ at: 1, what: 'resumed a Turn', kind: 'resume' }] }), 'fail', 'a recorded resume with no sample');
  assert.equal(judged([page('home'), page('account')], { ready: null }), 'inconclusive', 'never seen ready');
  assert.equal(judged([], { ready: null }), 'inconclusive', 'never ready, no page visited');
  for (const unread of ['database sessions', 'log', 'processes']) {
    assert.equal(judged([page('home'), page('account')], { unread: [unread] }), 'inconclusive', `${unread} could not be read`);
    assert.equal(judged([page('home'), page('account')], { unread: [unread], effects: [{ at: 1, what: 'extra worker', kind: 'process' }] }), 'fail', `${unread} unread beside a recorded process`);
  }
  // The same rules for every start, its private checks aside.
  assert.equal(quietStartup({ sampled: 0, effects: [{ at: 1, what: 'engine:9119', kind: 'connection' }] }).verdict, 'fail');
  assert.equal(quietStartup({ sampled: 80, ready: 5, unread: ['processes'], effects: [] }).verdict, 'inconclusive');
});

test('a connection or a database session inside a private check stays an effect; only the gateway\'s logged reads are its reads (#3532)', () => {
  const window = { wallFrom: 1000, wallTo: 2000 };
  const audit = { sampled: 4, ready: 10, unread: [], effects: [{ at: 1900, kind: 'database session', what: '1 sessions from the candidate' }, { at: 1950, kind: 'connection', what: 'out gtmworks-engine-first:9119' }],
    requests: [{ at: 1, kind: 'request', what: 'GET /rest/v1/people', method: 'GET', stamp: 1500 }, { at: 2, kind: 'request', what: 'POST /rest/v1/rpc/x', method: 'POST', stamp: 9000 }] };
  const observed = withRequests(audit, [window], { from: 0, to: 10000 });
  assert.deepEqual(observed.effects.map(effect => effect.kind), ['database session', 'connection', 'request'], 'kept with their kind, never dropped as private');
  assert.deepEqual(observed.privateReads, [{ at: 1, what: 'GET /rest/v1/people', method: 'GET' }]);
  const pages = ['home', 'account'].map(page => ({ page, status: 200, location: null, build: 'B', signedIn: true, signInForm: false }));
  assert.equal(privateStartup({ ...observed, pages }).verdict, 'fail');
  assert.equal(privateStartup({ ...withRequests({ ...audit, effects: [], requests: audit.requests.slice(0, 1) }, [window], { from: 0, to: 10000 }), pages }).verdict, 'pass', 'the healthy control');
  // The JSON the evidence holds is judged again the same way.
  const evidence = JSON.parse(JSON.stringify({ format: evidenceFormat, observations: { private: { check: 'privateStartup', args: [{ ...observed, pages }] } } }));
  assert.equal(judgeAgain(evidence, [{ name: 'private', check: 'privateStartup', defined: 3532 }]).private.verdict, 'fail');
});

test('evidence recorded before an observation was defined as it is now certifies nothing, yet its failures stand (#3532)', () => {
  const pages = ['home', 'account'].map(page => ({ page, status: 200, location: null, build: 'B', signedIn: true, signInForm: false }));
  const healthy = { check: 'privateStartup', args: [{ sampled: 4, ready: 10, unread: [], effects: [], pages }] };
  const expected = [{ name: 'private', check: 'privateStartup', defined: 3532 }];
  assert.equal(judgeAgain({ format: evidenceFormat, observations: { private: healthy } }, expected).private.verdict, 'pass');
  assert.equal(judgeAgain({ observations: { private: healthy } }, expected).private.verdict, 'inconclusive', 'evidence of no format');
  assert.equal(judgeAgain({ format: 3502, observations: { private: healthy } }, expected).private.verdict, 'inconclusive', 'an older format');
  const broken = { check: 'privateStartup', args: [{ sampled: 4, ready: 10, unread: [], effects: [{ at: 1, what: 'PATCH', kind: 'request' }], pages }] };
  assert.equal(judgeAgain({ observations: { private: broken } }, expected).private.verdict, 'fail', 'a failure old evidence holds stays a failure');
  // The old shape of the observation (a quiet start with no pages) is not the observation required now.
  const old = judgeAgain({ format: evidenceFormat, observations: { 'candidate start-up: private signed-in checks': { check: 'quietStartup', args: [{ sampled: 4, effects: [] }] } } });
  assert.equal(old['missing: candidate start-up: private signed-in checks'].verdict, 'inconclusive');
  assert.notEqual(overall(old), 'go');
});

test('a start observed before #3623 certifies none of the start-up observations, yet its failures stand (#3623)', () => {
  const pages = ['home', 'account'].map(page => ({ page, status: 200, location: null, build: 'B', signedIn: true, signInForm: false }));
  const healthy = { sampled: 4, ready: 10, unread: [], effects: [], privateReads: [{ at: 1, what: 'out rest:3000', method: 'CALL' }], pages };
  for (const name of ['candidate start-up: first start, before traffic and while warming', 'candidate start-up: repeated starts', 'candidate start-up: private signed-in checks']) {
    const expected = expectedObservations.filter(found => found.name === name);
    assert.equal(expected[0].defined, 3623, name);
    const observation = { check: expected[0].check, args: [healthy] };
    assert.equal(judgeAgain({ format: 3591, observations: { [name]: observation } }, expected)[name].verdict, 'inconclusive', `${name}: a 3591 run's pass, which may have counted a brief non-Engine connection as a read`);
    assert.equal(judgeAgain({ format: evidenceFormat, observations: { [name]: observation } }, expected)[name].verdict, 'pass', name);
    const broken = { check: expected[0].check, args: [{ ...healthy, effects: [{ at: 1, what: 'out gtmworks-engine-first:9119', kind: 'connection' }] }] };
    assert.equal(judgeAgain({ format: 3591, observations: { [name]: broken } }, expected)[name].verdict, 'fail', `${name}: an older failure stays one`);
  }
});

test('a failed poll of the connections proves nothing: it is missing coverage, never a connection seen gone (#3591)', async () => {
  const { connectionLives, tcpTable } = await import('../scripts/pair-handoff-connections.mjs');
  const header = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode';
  const engine = '   1: 0200A8C0:A1B2 0300A8C0:23A7 01 00000000:00000000 00:00000000 00000000  1000        0 1 1 0 20 4 30 10 -1';
  assert.deepEqual(tcpTable({ code: 0, out: `${header}\n${engine}\n` }), [{ local: { ip: '192.168.0.2', port: 0xA1B2 }, remote: { ip: '192.168.0.3', port: 9127 }, state: 'established' }]);
  assert.deepEqual(tcpTable({ code: 0, out: `${header}\n` }), [], 'a table with no connection: none');
  assert.equal(tcpTable({ code: 1, out: '' }), null, 'the read failed');
  assert.equal(tcpTable({ code: 0, out: '' }), null, 'nothing read, though the shell said it went well: not a container with no connections');
  assert.equal(tcpTable({ code: 0, out: 'cat: /proc/net/tcp: No such file or directory\n' }), null, 'no table');

  const one = [{ ends: '41394 192.168.0.3:9127', what: 'out gtmworks-engine-first:9127' }];
  const lives = connectionLives();
  lives.poll(one, 1200, 1);
  lives.poll(null, 1450, 2);
  lives.poll(null, 1700, 3);
  assert.equal(lives.lives[0].gone, null, 'failed polls end no life');
  assert.equal(lives.unread, true, 'and are missing coverage');
  lives.poll([], 1950, 4);
  assert.equal(lives.lives[0].gone, 1950, 'only a successful poll without it sees it gone');
  lives.poll(one, 2200, 5);
  assert.equal(lives.lives.length, 2, 'the same ends seen again later are another connection');

  const clean = connectionLives();
  clean.poll(one, 1200, 1); clean.poll([], 1450, 2);
  assert.equal(clean.unread, false);
  // As judged: a connection whose polls failed after it was seen is never a one-answer call, and the observation stays
  // short of a pass for the missing coverage.
  const pages = ['home', 'account'].map(page => ({ page, status: 200, location: null, build: 'B', signedIn: true, signInForm: false }));
  const judged = (log, unread) => privateStartup({ ...withRequests({ sampled: 4, ready: 10, unread, effects: [], connections: log.lives, requests: [] }, [{ wallFrom: 1000, wallTo: 2000 }], { from: 0, to: 30000 }), pages }).verdict;
  const hidden = connectionLives(); hidden.poll(one, 1200, 1); hidden.poll(null, 1450, 2);
  assert.equal(judged(hidden, ['connections']), 'fail', 'never seen gone: an effect');
  assert.equal(judged(clean, []), 'pass', 'seen gone inside the check: its call of one answer');
});
