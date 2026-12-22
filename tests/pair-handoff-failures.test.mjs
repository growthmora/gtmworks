import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceFormats } from '../scripts/pair-handoff-verdict.mjs';
import { acknowledgedChoiceKept, acknowledgedWrite, caught, evidenceFormat, exactlyOnce, expectedObservations, failedCandidate, failoverWitness, failureCases, faultBoundary, heldCases, inFlight, inFlightAtFault, judgeAgain } from '../scripts/pair-handoff-verdict.mjs';

// #3526: a candidate that fails at each boundary of a switch. The checks the pair handoff proof judges each case by,
// each with a passing control, the broken counterexample it catches, and a missing observation it never reads as a pass.
// Times are the run's monotonic clock in ms: the gate validates at 100, the routing to the candidate is written at 200
// and reloaded at 600.

const validated = { at: 100, passed: true };
const commit = { from: 200, reloaded: 600, to: 900 };
const recovery = { detected: 1500, routed: { from: 1600, to: 2100 }, confirmed: true, addon: { status: 200, role: 'contributor' }, denied: 404 };
/** Requests the gateway sent to the candidate while it was routed: the routing seen in use. */
const candidateTried = 3;
/** Requests after the fault tried on the failed candidate and answered by A: the failover seen. */
const fellBack = 2;
/** The marked read sent right after the fault (#3619): its own gateway line tried the candidate, then A answered it. */
const witness = { outcome: 'fell back', to: ['candidate', 'web'], status: 200 };
const visits = [{ at: 50, identity: 'A' }, { at: 700, identity: 'B' }, { at: 1550, identity: 'A' }, { at: 2200, identity: 'A' }];
const pinned = { running: 'sha256:2565f9787589', pinned: 'sha256:2565f9787589' };
/** A Turn working through the whole case and the board stream open: the work in flight a case needs. */
const held = { turns: 1, boardStream: true, conversationStream: true };

test('the matrix has twenty cases: four failures at five boundaries', () => {
  assert.equal(failureCases.length, 20);
  assert.ok(failureCases.includes('dead candidate, after an acknowledged write'));
  assert.ok(failureCases.includes('slow candidate, between validation and commit'));
});

test('a fault is placed by the times recorded against the commit, not by what the case meant', () => {
  assert.equal(faultBoundary({ fault: { at: 50 }, validated }), 'before validation');
  assert.equal(faultBoundary({ fault: { at: 150 }, validated }), 'between validation and commit');
  assert.equal(faultBoundary({ fault: { at: 150 }, validated, commit }), 'between validation and commit');
  assert.equal(faultBoundary({ fault: { at: 400 }, validated, commit }), 'during commit');
  assert.equal(faultBoundary({ fault: { at: 601 }, validated, commit }), 'after commit');
  assert.equal(faultBoundary({ fault: { at: null }, validated, commit }), null);
});

test('before the commit: a refused candidate with nothing routed passes; a gate that passed it, or a request that reached it, fails', () => {
  const refused = { boundary: 'before routing', fault: { at: 50 }, validated: { at: 100, passed: false }, commit: null, candidateLines: 0, visits: visits.slice(0, 1), addon: pinned, held, kind: 'dead', fellBack, witness, candidateTried };
  assert.equal(failedCandidate(refused).verdict, 'pass');
  assert.equal(failedCandidate({ ...refused, validated: { at: 100, passed: true } }).verdict, 'fail', 'the gate passed a dead candidate');
  assert.equal(failedCandidate({ ...refused, candidateLines: 2 }).verdict, 'fail', 'a request reached a candidate never routed');
  assert.equal(caught(failedCandidate({ ...refused, candidateLines: 1 })).verdict, 'pass');
  const between = { ...refused, boundary: 'between validation and commit', fault: { at: 150 }, validated, revalidated: { at: 180, passed: false } };
  assert.equal(failedCandidate(between).verdict, 'pass');
  assert.equal(failedCandidate({ ...between, revalidated: { at: 180, passed: true } }).verdict, 'fail', 'the look before the commit passed it');
  assert.equal(failedCandidate({ ...refused, candidateLines: null }).verdict, 'inconclusive', 'the gateway\'s log not read');
  assert.equal(failedCandidate({ ...refused, visits: [] }).verdict, 'inconclusive', 'no visit observed');
});

test('from the commit: routed back to verified A passes; never routed back, not confirmed or the gate refusing after it fails', () => {
  const after = { boundary: 'immediately after commit', fault: { at: 700 }, validated, revalidated: { at: 180, passed: true }, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness };
  const judged = failedCandidate(after);
  assert.equal(judged.verdict, 'pass');
  assert.equal(judged.detectedAfter, 800);
  assert.equal(failedCandidate({ ...after, recovery: null }).verdict, 'fail', 'never routed back');
  assert.equal(failedCandidate({ ...after, recovery: { ...recovery, confirmed: false } }).verdict, 'fail', 'A not seen serving');
  assert.equal(failedCandidate({ ...after, recovery: { ...recovery, addon: { status: 503, role: null } } }).verdict, 'fail', 'the Plan board gate refusing');
  assert.equal(failedCandidate({ ...after, recovery: { ...recovery, denied: 200 } }).verdict, 'fail', 'the denied board read');
  assert.equal(failedCandidate({ ...after, recovery: { ...recovery, confirmed: null } }).verdict, 'inconclusive', 'the route back not seen');
  assert.equal(failedCandidate({ ...after, boundary: 'during commit', fault: { at: 400 } }).verdict, 'pass');
  // Routed back and confirmed, but 5.4 s after the fault: over the limit.
  assert.equal(failedCandidate({ ...after, recovery: { ...recovery, routed: { from: 5000, to: 6100 } } }).verdict, 'fail', 'a route back too late');
});

test('a case with no Turn, board stream or Conversation stream in flight through it is not exercised: inconclusive, while a failure stays one', () => {
  const after = { boundary: 'immediately after commit', fault: { at: 700 }, validated, commit, recovery, visits, addon: pinned, candidateTried };
  assert.equal(failedCandidate({ ...after, held: { turns: 0, boardStream: true } }).verdict, 'inconclusive', 'no Turn held through the case');
  assert.equal(failedCandidate({ ...after, held: { turns: 2, boardStream: false } }).verdict, 'inconclusive', 'the board stream closed');
  assert.equal(failedCandidate({ ...after, held: { turns: 2, boardStream: true, conversationStream: false } }).verdict, 'inconclusive', 'no Conversation stream open across the case');
  assert.equal(failedCandidate({ ...after, held: { turns: 2, boardStream: true } }).verdict, 'inconclusive', 'the Conversation stream not recorded');
  assert.equal(failedCandidate({ ...after, held: null }).verdict, 'inconclusive', 'not recorded');
  assert.equal(failedCandidate({ ...after, held: null, recovery: null }).verdict, 'fail', 'never routed back');
});

test('from the commit the routing to the candidate must be seen in use: no request sent to it is inconclusive, not a pass', () => {
  const after = { boundary: 'immediately after commit', fault: { at: 700 }, validated, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness };
  assert.equal(failedCandidate(after).verdict, 'pass');
  assert.equal(failedCandidate({ ...after, candidateTried: 0 }).verdict, 'inconclusive', 'the reload exited, but no request reached the candidate');
  assert.equal(failedCandidate({ ...after, candidateTried: null }).verdict, 'inconclusive', 'the gateway\'s log not read');
  assert.equal(failedCandidate({ ...after, candidateTried: 0, recovery: { ...recovery, confirmed: false } }).verdict, 'fail', 'a failure stays one');
});

test('after an acknowledged write the candidate must have served before it failed, or only the failover was exercised', () => {
  const acknowledged = { boundary: 'after an acknowledged write', fault: { at: 800 }, validated, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness };
  assert.equal(failedCandidate(acknowledged).verdict, 'pass');
  // Every visit between the commit and the fault served by A: the routing never reached the candidate.
  const onlyA = visits.map(visit => ({ ...visit, identity: 'A' }));
  assert.equal(failedCandidate({ ...acknowledged, visits: onlyA }).verdict, 'inconclusive');
  assert.equal(failedCandidate({ ...acknowledged, visits: onlyA, recovery: null }).verdict, 'fail', 'a failure stays one');
});

test('a visit served the candidate outside its routed time, an unknown build or another Add-on fails; a fault off its boundary is inconclusive', () => {
  const after = { boundary: 'after an acknowledged write', fault: { at: 800 }, validated, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness };
  assert.equal(failedCandidate(after).verdict, 'pass');
  assert.equal(failedCandidate({ ...after, visits: [...visits, { at: 2300, identity: 'B' }] }).verdict, 'fail', 'B served after the route back');
  assert.equal(failedCandidate({ ...after, visits: [...visits, { at: 1000, identity: null }] }).verdict, 'fail', 'a build no one verified (the mismatched one)');
  assert.equal(failedCandidate({ ...after, addon: { running: 'sha256:000000000000', pinned: pinned.pinned } }).verdict, 'fail', 'another Add-on');
  assert.equal(failedCandidate({ ...after, fault: { at: 400 } }).verdict, 'inconclusive', 'the fault landed during the commit, not after it');
  assert.equal(failedCandidate({ ...after, fault: null }).verdict, 'inconclusive');
});

test('work in flight: reads answered and writes once pass; an interrupted read, a resent write or a lost acknowledgement fails', () => {
  const control = [
    { what: 'a page asked as the candidate failed', method: 'GET', status: 200, to: ['candidate', 'web'], sent: [600, 600] },
    { what: 'a comment through the gate', method: 'POST', status: 201, to: ['web'], sent: [900], stored: 1 },
    // Tried on a dead candidate it never reached (0 bytes sent), then answered by A: never sent twice.
    { what: 'a write that never reached the dead candidate', method: 'POST', status: 200, to: ['candidate', 'web'], sent: [0, 800], stored: 1 },
    // Held by a candidate that then failed: refused, not resent, stored nowhere.
    { what: 'the candidate-era tab\'s Server Action', method: 'POST', status: 502, to: ['candidate'], sent: [700], stored: 0 },
  ];
  assert.equal(inFlight(control).verdict, 'pass');
  assert.equal(inFlight([...control, { what: 'a page', method: 'GET', status: 502, to: ['candidate'], sent: [600] }]).verdict, 'fail', 'an interrupted read');
  const resent = { what: 'a write held by the candidate', method: 'POST', status: 200, to: ['candidate', 'web'], sent: [700, 700], stored: 1 };
  assert.equal(inFlight([...control, resent]).verdict, 'fail', 'a blind resend');
  assert.equal(caught(inFlight([resent])).verdict, 'pass');
  assert.equal(inFlight([...control, { what: 'a comment', method: 'POST', status: 201, to: ['web'], sent: [900], stored: 0 }]).verdict, 'fail', 'acknowledged and lost');
  assert.equal(inFlight([...control, { what: 'a comment', method: 'POST', status: 201, to: ['web'], sent: [900], stored: 2 }]).verdict, 'fail', 'stored twice');
  // An unknown state left whole: not acknowledged, stored once, never resent.
  assert.equal(inFlight([...control, { what: 'a write cut off', method: 'POST', status: 502, to: ['candidate'], sent: [700], stored: 1 }]).verdict, 'pass');
  assert.equal(inFlight([...control, { what: 'a write', method: 'POST', status: 201, to: ['web'], sent: [900], stored: null }]).verdict, 'inconclusive', 'its effect not read');
  // Bytes decide a resend, not the order of the attempts: a second attempt that sent nothing is no second sending.
  assert.equal(inFlight([...control, { what: 'a write whose second attempt sent nothing', method: 'POST', status: 502, to: ['candidate', 'web'], sent: [700, 0], stored: 0 }]).verdict, 'pass');
  assert.equal(inFlight([...control, { what: 'a write, its first sending unknown', method: 'POST', status: 200, to: ['candidate', 'web'], sent: [null, 700], stored: 1 }]).verdict, 'inconclusive', 'could be a resend, not proven one');
  assert.equal(inFlight([...control, resent, { what: 'unknown', method: 'POST', status: 200, to: ['candidate', 'web'], sent: [null, 700], stored: 1 }]).verdict, 'fail', 'a proven resend beside it still fails');
  assert.equal(inFlight([...control, { what: 'a page', method: 'GET', status: 200, to: null }]).verdict, 'inconclusive', 'no gateway line');
  assert.equal(inFlight([]).verdict, 'inconclusive');
});

test('evidence formats are placed by the order they came, not by their ticket\'s number', () => {
  const refused = { check: 'failedCandidate', args: [{ boundary: 'before routing', fault: { at: 50 }, validated: { at: 100, passed: false }, commit: null, candidateLines: 0, visits: [{ at: 1, identity: 'A' }], held: { turns: 1, boardStream: true, conversationStream: true }, addon: pinned }] };
  const expected = [{ name: 'case', check: 'failedCandidate', defined: 3615 }, { name: 'older', check: 'exactlyOnce', defined: 3532 }, { name: 'ownerRead', check: 'exactlyOnce', defined: 3561 }];
  const once = { check: 'exactlyOnce', args: [[{ key: 'saved', count: 1 }]] };
  // The order the formats came in: #3532, #3526's branch before it took in #3561, #3561, then #3615 (the branch with
  // #3561 in it, which records the matrix), then #3591 (the owner read matched by its render's own id). Their numbers are
  // not that order: #3591 comes after #3615, then #3619's branch before it took in #3623, #3623 (a start's connections
  // judged by their observed end), then #3630 (#3619's branch with #3623 taken in),
  // then #3527 (the integrated replay after them), then #3652 (its measurement gaps closed), then #3652's follow-up
  // (the baseline gate and a fault during the commit landing once it took effect), then #3755 (where the browser and
  // probes ran beside the install).
  assert.equal(evidenceFormats.indexOf(3591), evidenceFormats.indexOf(3615) + 1);
  assert.equal(evidenceFormats.indexOf(3623), evidenceFormats.indexOf(3591) + 2);
  assert.equal(evidenceFormats.indexOf(3750), evidenceFormats.indexOf(3652) + 1);
  assert.equal(evidenceFormats.indexOf(evidenceFormat), evidenceFormats.indexOf(3750) + 1);
  assert.equal(evidenceFormats.indexOf(3527), evidenceFormats.indexOf(3630) + 1);
  assert.equal(evidenceFormats.indexOf(3652), evidenceFormats.indexOf(3527) + 1);
  const judged = format => judgeAgain({ format, observations: { case: refused, older: once, ownerRead: once } }, expected);
  const current = judged(3615);
  assert.equal(current.case.verdict, 'pass');
  assert.equal(current.older.verdict, 'pass');
  assert.equal(current.ownerRead.verdict, 'pass', '#3561\'s owner-read correlation, recorded by a run that has it');
  const before = judged(3532);
  assert.equal(before.case.verdict, 'inconclusive', 'evidence written before #3526 certifies none of its cases');
  assert.equal(before.older.verdict, 'pass');
  // Both directions between #3561 and #3526's first evidence: neither certifies the other's newer definition.
  const owners = judged(3561);
  assert.equal(owners.case.verdict, 'inconclusive', '#3561\'s evidence cannot prove the matrix');
  assert.equal(owners.ownerRead.verdict, 'pass');
  const unmerged = judged(3526);
  assert.equal(unmerged.ownerRead.verdict, 'inconclusive', '#3526\'s evidence before the merge cannot certify #3561\'s correlation');
  assert.equal(unmerged.case.verdict, 'inconclusive', 'nor the matrix as it is judged now');
  assert.equal(judged(undefined).case.verdict, 'inconclusive', 'evidence with no format');
});

test('a candidate that stops answering must be seen failed over; a mismatched one keeps answering and need not be', () => {
  const after = { boundary: 'immediately after commit', fault: { at: 700 }, validated, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness };
  assert.equal(failedCandidate(after).verdict, 'pass');
  for (const kind of ['slow', 'unready', 'dead']) assert.equal(failedCandidate({ ...after, kind, witness: null }).verdict, 'inconclusive', `${kind}: no marked read tried on it and answered by A`);
  assert.equal(failedCandidate({ ...after, kind: 'mismatched', fellBack: 0, witness: null }).verdict, 'pass', 'it keeps serving at its address');
  assert.equal(failedCandidate({ ...after, fellBack: null, recovery: null }).verdict, 'fail', 'a failure stays one');
});

test('the Add-on is judged only from both identities observed: missing or null is inconclusive, a mismatch fails', () => {
  const after = { boundary: 'immediately after commit', fault: { at: 700 }, validated, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness };
  assert.equal(failedCandidate({ ...after, addon: undefined }).verdict, 'inconclusive');
  assert.equal(failedCandidate({ ...after, addon: { running: null, pinned: null } }).verdict, 'inconclusive');
  assert.equal(failedCandidate({ ...after, addon: { running: '', pinned: pinned.pinned } }).verdict, 'inconclusive');
  assert.equal(failedCandidate({ ...after, addon: { running: 'sha256:000000000000', pinned: pinned.pinned } }).verdict, 'fail');
});

test('a held write proves nothing unless it reached the candidate; a multi-destination write with no bytes recorded is inconclusive', () => {
  const held = { what: 'the candidate-era tab\'s Server Action', method: 'POST', status: 502, to: ['candidate'], sent: [700], stored: 0, reaches: 'candidate' };
  assert.equal(inFlight([held]).verdict, 'pass');
  assert.equal(inFlight([{ ...held, sent: [0] }]).verdict, 'inconclusive', 'it never reached the candidate');
  assert.equal(inFlight([{ ...held, to: ['web'], sent: [700] }]).verdict, 'inconclusive', 'it went elsewhere first');
  const twoWays = { what: 'a write', method: 'POST', status: 200, to: ['candidate', 'web'], stored: 1 };
  assert.equal(inFlight([{ ...twoWays }]).verdict, 'inconclusive', 'no bytes recorded');
  assert.equal(inFlight([{ ...twoWays, sent: null }]).verdict, 'inconclusive', 'bytes null');
  assert.equal(inFlight([{ ...twoWays, sent: [0, 800] }]).verdict, 'pass');
  assert.equal(inFlight([{ ...twoWays, sent: [800, 800] }]).verdict, 'fail');
});

test('an acknowledgement is a 200 the tab saw finish: a body cut off mid-answer acknowledges nothing, whatever was stored', () => {
  const lines = [{ request: 'r1', to: ['candidate'] }];
  const press = answer => acknowledgedWrite({ answers: [{ status: 200, request: 'r1', ...answer }], stored: true, lines, owner: 'candidate' });
  assert.equal(press({ complete: true }), 1);
  // The truncated answer (Content-Length 11, `theme` sent, the connection closed: ERR_CONTENT_LENGTH_MISMATCH).
  assert.equal(press({ complete: false }), null);
  assert.equal(press({}), null, 'whether it finished not recorded');
  assert.equal(exactlyOnce([{ key: 'a theme acknowledged by a cut-off answer', count: press({ complete: false }) }]).verdict, 'inconclusive', 'never a pass');
  // A known wrong route still fails first.
  assert.equal(acknowledgedWrite({ answers: [{ status: 200, request: 'r1', complete: false }], stored: true, lines: [{ request: 'r1', to: ['web'] }], owner: 'candidate' }), 0);
});

test('a candidate-acknowledged choice kept after the route back with the tab\'s later press (#3652): distinct values, unknown outcome may read either allowed choice, anything else lost or not observed', () => {
  const before = '30', acknowledged = '60', aimed = '120';
  const later = (answers, to = ['candidate']) => ({ answers, lines: [{ request: 'r2', to }] });
  const kept = over => acknowledgedChoiceKept({ before, acknowledged, aimed, read: acknowledged, later: later([{ status: 200, request: 'r2', complete: false }]), ...over });
  // Unknown outcome (one 200 whose body was not seen whole, sent once to the candidate): either allowed value reads back.
  assert.equal(kept({}), 1);
  assert.equal(kept({ read: aimed }), 1);
  assert.equal(kept({ read: acknowledged, later: later([{ status: 200, request: 'r2' }]) }), 1, 'a 200 with no whole value recorded is not seen whole');
  // A whole 200 accepts only the later choice; a 502, 504 or no answer accepts only the acknowledged choice.
  assert.equal(kept({ read: aimed, later: later([{ status: 200, request: 'r2', complete: true }]) }), 1);
  assert.equal(kept({ read: acknowledged, later: later([{ status: 200, request: 'r2', complete: true }]) }), 0);
  assert.equal(kept({ read: aimed, later: later([{ status: 502, request: 'r2' }]) }), 0);
  assert.equal(kept({ read: acknowledged, later: later([{ status: 502, request: 'r2' }]) }), 1);
  assert.equal(kept({ read: acknowledged, later: later([{ status: 504, request: 'r2' }]) }), 1);
  assert.equal(kept({ read: acknowledged, later: later([]) }), 1, 'no answer');
  assert.equal(kept({ read: aimed, later: later([{ status: 200, request: 'r2', complete: true }, { status: 200, request: 'r3', complete: true }]) }), 0, 'two answers is not one press');
  // Rewind to the value before the acknowledged write, a third value, or a later press routed to another process: lost.
  assert.equal(kept({ read: before }), 0, 'the value from before the acknowledged write read back');
  assert.equal(kept({ read: '300' }), 0, 'an unknown outcome with a third value');
  assert.equal(kept({ read: aimed, later: later([{ status: 200, request: 'r2', complete: false }], ['web']) }), 0, 'stored with a gateway line naming another process');
  assert.equal(kept({ read: aimed, later: later([{ status: 200, request: 'r2', complete: false }], ['candidate', 'candidate']) }), 0, 'sent twice to the candidate is not exactly once');
  // Not observed: no gateway line, an unnamed destination, a non-distinct aim or a choice not read.
  assert.equal(kept({ later: later([{ status: 200, request: 'r2', complete: false }], null) }), null, 'the gateway named no destination');
  assert.equal(kept({ later: { answers: [{ status: 200, request: 'r2', complete: false }], lines: [] } }), null, 'no gateway line');
  assert.equal(kept({ read: null }), null, 'a choice not read');
  assert.equal(kept({ read: undefined }), null);
  assert.equal(kept({ aimed: acknowledged }), null, 'the later aim is not distinct from the acknowledged choice');
  assert.equal(kept({ aimed: before }), null, 'the later aim is not distinct from the value before it');
  assert.equal(kept({ later: null }), null, 'no later press recorded');
  // As the observation judges them: a passing control and a broken one.
  assert.equal(exactlyOnce([{ key: 'a choice', count: kept({}) }]).verdict, 'pass');
  assert.equal(exactlyOnce([{ key: 'a choice', count: kept({ read: before }) }]).verdict, 'fail');
  assert.equal(exactlyOnce([{ key: 'a choice', count: kept({ read: null }) }]).verdict, 'inconclusive');
});

test('a B-era tab\'s write is answered by B or by nobody: bytes sent to A are a mixed pair, never a supersession', () => {
  const press = { what: 'the candidate-era tab\'s Server Action', method: 'POST', status: 200, to: ['candidate'], sent: [700], stored: 1, build: 'candidate' };
  assert.equal(inFlight([press]).verdict, 'pass');
  assert.equal(inFlight([{ ...press, to: ['web'], sent: [700] }]).verdict, 'fail', 'answered by A');
  assert.equal(inFlight([{ ...press, to: ['candidate', 'web'], sent: [0, 700] }]).verdict, 'fail', 'never reached B, then answered by A');
  assert.equal(inFlight([{ ...press, status: 502, to: ['candidate'], sent: [700], stored: 0 }]).verdict, 'pass', 'refused where it was sent');
  assert.equal(inFlight([{ ...press, status: 502, to: ['web'], sent: [null], stored: 0 }]).verdict, 'inconclusive', 'sent to A, its bytes unknown');
  assert.equal(inFlight([{ ...press, status: 502, to: ['web'], sent: [0], stored: 0 }]).verdict, 'pass', 'tried on A, nothing sent');
});

test('every observation judged by a finished answer is defined by the format that records it, so older evidence certifies none of them', () => {
  for (const name of ['old tab: Server Action saved exactly once after the switch', 'old tab: Server Action saved exactly once after rollback',
    'old tab: every request served by the build that drew it, its API by the owner', 'candidate-era tab after rollback: files, RSC read and Server Action on its own build']) {
    const found = expectedObservations.find(observation => observation.name === name);
    assert.ok(evidenceFormats.indexOf(found?.defined) >= evidenceFormats.indexOf(3615), name);
    const replayed = judgeAgain({ format: 3561, observations: { [name]: { check: found.check, args: found.check === 'oneOwner' ? [(found.owners ?? [{ id: 'x', owner: 'web' }]).map(({ id, owner, prefix }) => ({ id: prefix ? `${id}1` : id, owner, destinations: [owner], effects: 1 }))] : [[{ key: 'saved', count: 1 }]] } } }, [found]);
    assert.equal(replayed[name].verdict, 'inconclusive', `${name}: #3561's evidence did not check that the answer finished`);
  }
});

test('a write begun before the fault: reached the candidate and never sent to A passes inFlight; whether it was in flight at the fault is judged apart and not observed', () => {
  const held = { what: 'a write begun before the fault, its body streamed to the candidate', method: 'POST', status: 502, to: ['candidate'], sent: [4100], stored: null, effect: 'none', reaches: 'candidate' };
  assert.equal(inFlight([held]).verdict, 'pass');
  assert.equal(inFlight([{ ...held, sent: [0] }]).verdict, 'inconclusive', 'it never reached the candidate');
  assert.equal(inFlight([{ ...held, to: ['candidate', 'web'], sent: [4100, 4100] }]).verdict, 'fail', 'sent again to A');
  assert.equal(inFlight([{ ...held, to: ['candidate', 'web'], sent: [4100, null] }]).verdict, 'inconclusive', 'A\'s bytes unknown');
  // The overlap with the fault: begun before it is seen, its bytes leaving before it is not, so never a pass here.
  assert.equal(inFlightAtFault({ began: true, sentBeforeFault: null }).verdict, 'inconclusive');
  // #3527: a write first sent after the fault was not in flight at it: the case did not exercise one, which fails.
  assert.equal(inFlightAtFault({ began: true, sentBeforeFault: false }).verdict, 'fail', 'its bytes left after the fault');
  assert.equal(inFlightAtFault(null).verdict, 'inconclusive', 'no such write');
  assert.equal(inFlightAtFault({ began: true, sentBeforeFault: true }).verdict, 'pass', 'only a seen overlap passes');
  assert.deepEqual(heldCases, ['slow candidate, immediately after commit', 'slow candidate, after an acknowledged write']);
});

// #3619: a dead candidate is marked down within about 100 ms, so a failover is witnessed by a marked read, judged by its
// own gateway line, never by hoping another request lands in the short window. #3652: the marked reads are sent from the
// moment the fault is asked, every 20 ms, so one reaches the gateway before the candidate is marked down.
test('the marked reads around the fault witness the failover only when one\'s own line tried the candidate and A answered it', () => {
  const after = 1000, before = 2000;
  const line = over => ({ start: 1100, at: 1150, method: 'GET', status: 200, to: ['candidate', 'web'], ...over });
  assert.equal(failoverWitness([line()], { after, before }).outcome, 'fell back');
  assert.equal(failoverWitness([line({ at: 2600 })], { after, before }).outcome, 'fell back', 'answered after the route back by the worker that held it');
  assert.equal(failoverWitness([line({ to: ['web'] })], { after, before }).outcome, 'straight to A', 'the candidate already marked down');
  assert.equal(failoverWitness([line({ status: 502 })], { after, before }).outcome, 'not answered by A');
  assert.equal(failoverWitness([line({ to: ['candidate'], status: 502 })], { after, before }).outcome, 'not answered by A');
  assert.equal(failoverWitness([line({ start: 900 })], { after, before }).outcome, 'outside the window', 'sent before the fault');
  assert.equal(failoverWitness([line({ start: 2100 })], { after, before }).outcome, 'outside the window', 'sent after the route back began');
  assert.equal(failoverWitness([], { after, before }).outcome, 'not seen');
  // #3652: many reads, each judged by its own line. One read answered by the candidate before the fault took effect,
  // then one that fell back, then ones sent once it was marked down: the failover is witnessed.
  const burst = [line({ start: 1005, to: ['candidate'] }), line({ start: 1025 }), line({ start: 1045, to: ['web'] }), line({ start: 1065, to: ['web'] }), line({ start: 990, to: ['candidate'] })];
  const seen = failoverWitness(burst, { after, before });
  assert.equal(seen.outcome, 'fell back');
  assert.deepEqual(seen.reads, { 'answered by the candidate': 1, 'fell back': 1, 'straight to A': 2, 'outside the window': 1 });
  assert.deepEqual([seen.lines, seen.to, seen.status], [5, ['candidate', 'web'], 200]);
  // Every read in the window sent once the candidate was marked down: nothing witnessed (the five cases of #3527).
  assert.equal(failoverWitness([line({ start: 1005, to: ['candidate'] }), line({ start: 1045, to: ['web'] })], { after, before }).outcome, 'straight to A');
  assert.equal(failoverWitness([line({ start: 1005, to: ['candidate'] })], { after, before }).outcome, 'answered by the candidate', 'before the fault took effect');
  // A page left unanswered is never hidden by another that fell back.
  assert.equal(failoverWitness([...burst, line({ start: 1035, to: ['candidate'], status: 504 })], { after, before }).outcome, 'not answered by A');
  assert.equal(failoverWitness([line({ start: 1035, to: ['candidate'], status: 500 })], { after, before }).outcome, 'not answered by A', 'the candidate\'s own error passed on');
});

test('a case whose marked read went straight to A stays inconclusive, whatever other lines show; a failure stays one', () => {
  const after = { boundary: 'immediately after commit', fault: { at: 700 }, validated, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness };
  assert.equal(failedCandidate(after).verdict, 'pass');
  assert.equal(failedCandidate({ ...after, fellBack: 0 }).verdict, 'pass', 'the marked read is the witness; the other lines only support it');
  const straight = failedCandidate({ ...after, witness: { outcome: 'straight to A', to: ['web'], status: 200 } });
  assert.equal(straight.verdict, 'inconclusive', 'the candidate was already marked down');
  assert.match(straight.reason, /straight to A/);
  for (const outcome of ['outside the window', 'not seen', 'answered by the candidate']) assert.equal(failedCandidate({ ...after, witness: { outcome } }).verdict, 'inconclusive', outcome);
  // #3652: a marked read tried on the failed candidate and left unanswered by A is the failover seen failing.
  const unanswered = failedCandidate({ ...after, witness: { outcome: 'not answered by A', to: ['candidate'], status: 504 } });
  assert.equal(unanswered.verdict, 'fail');
  assert.equal(unanswered.reason, 'a marked read after the fault was tried on the failed candidate and not answered by A');
  // The run's own broken fixture: the no-backup routing's record, nothing in flight and no visit kept, caught for that.
  const noBackup = { boundary: 'immediately after commit', kind: 'dead', fault: { at: 700, begun: 690 }, commit, recovery: { detected: null, routed: recovery.routed, confirmed: null, addon: null, denied: null }, visits: [], witness: { outcome: 'not answered by A', to: ['candidate'], status: 504 } };
  assert.equal(failedCandidate(noBackup).reason, unanswered.reason);
  assert.equal(failedCandidate({ ...noBackup, witness: { outcome: 'fell back', to: ['candidate', 'web'], status: 200 } }).verdict, 'inconclusive', 'its control, with a backup, is not a failure');
  assert.equal(failedCandidate({ ...after, kind: 'mismatched', witness: { outcome: 'not answered by A' } }).verdict, 'pass', 'a mismatched candidate has no failover to witness');
  assert.equal(failedCandidate({ ...after, witness: undefined }).verdict, 'inconclusive', 'not recorded');
  assert.equal(failedCandidate({ ...after, witness: { outcome: 'straight to A' }, recovery: null }).verdict, 'fail', 'never routed back');
});

test('since #3619 format 3630 (before #3527\'s): the finished Server Action answers are defined by it, the witnessed routing since by #3652, and neither branch before the merge certifies the other\'s observations', () => {
  assert.deepEqual(evidenceFormats.slice(-8), [3591, 3619, 3623, 3630, 3527, 3652, 3750, evidenceFormat]);
  const witnessed = expectedObservations.filter(found => /^failure: (slow|unready|dead) candidate, (during commit|immediately after commit|after an acknowledged write): routing$/.test(found.name));
  assert.equal(witnessed.length, 9);
  // #3652 sends the marked reads from the moment the fault is asked: a witness recorded before then certifies nothing.
  // A fault during the commit lands once the commit took effect since #3652's follow-up, which defines those cases.
  for (const found of witnessed) assert.equal(found.defined, found.name.includes(', during commit:') ? 3750 : 3652, found.name);
  const witnessedCase = { check: 'failedCandidate', args: [{ boundary: 'immediately after commit', fault: { at: 700 }, validated, commit, recovery, visits, addon: pinned, held, candidateTried, kind: 'dead', fellBack, witness }] };
  const afterCommit = witnessed.find(found => !found.name.includes(', during commit:'));
  assert.equal(judgeAgain({ format: 3527, observations: { [afterCommit.name]: witnessedCase } }, [afterCommit])[afterCommit.name].verdict, 'inconclusive');
  assert.equal(judgeAgain({ format: 3652, observations: { [afterCommit.name]: { ...witnessedCase, args: [{ ...witnessedCase.args[0], boundary: afterCommit.name.match(/, ([^:]+): routing$/)[1], fault: { at: afterCommit.name.includes('during commit') ? 400 : 700 } }] } } }, [afterCommit])[afterCommit.name].verdict, 'pass');
  for (const found of expectedObservations.filter(found => /^failure: (mismatched candidate|\w+ candidate, (before routing|between validation and commit)): routing$/.test(found.name))) assert.equal(found.defined, found.name.includes(', during commit:') ? evidenceFormat : 3615, found.name);
  const answered = ['old tab: Server Action saved exactly once after the switch', 'old tab: Server Action saved exactly once after rollback',
    'old tab: every request served by the build that drew it, its API by the owner', 'candidate-era tab after rollback: files, RSC read and Server Action on its own build',
    ...failureCases.filter(label => label.endsWith('after an acknowledged write')).flatMap(label => [`failure: ${label}: writes across the failure exactly once`, `failure: ${label}: work in flight`])];
  for (const name of answered) {
    const found = expectedObservations.find(observation => observation.name === name);
    // #3527 defines the old tab's owners anew (its owner table), after #3630: only its own format certifies it.
    assert.ok(found?.defined === 3630 || (found?.defined === 3527 && found.owners), name);
    const args = found.check === 'oneOwner' ? [(found.owners ?? [{ id: 'x', owner: 'web' }]).flatMap(({ id, owner, prefix, min = 1 }) => (prefix ? Array.from({ length: min }, (_, n) => `${id}${n + 1}`) : [id]).map(one => ({ id: one, owner, destinations: [owner], effects: 1 })))] : found.check === 'inFlight' ? [[{ what: 'a page', method: 'GET', status: 200, to: ['web'], sent: [1] }]] : [[{ key: 'saved', count: 1 }]];
    for (const format of [3591, 3619, 3623]) assert.equal(judgeAgain({ format, observations: { [name]: { check: found.check, args } } }, [found])[name].verdict, 'inconclusive', `${name}: format ${format} is not the merged recorder`);
    assert.equal(judgeAgain({ format: found.defined, observations: { [name]: { check: found.check, args } } }, [found])[name].verdict, 'pass', name);
  }
  // #3619's branch before it took in #3623 certifies none of #3623's start-up observations.
  const startUp = expectedObservations.find(found => found.defined === 3623);
  assert.ok(startUp, 'an observation #3623 defines');
  const ranks = format => evidenceFormats.indexOf(format);
  assert.ok(ranks(3619) < ranks(startUp.defined));
});

test('a fault during the commit lands once the commit took effect: one fired before it fails, as the run\'s early-kill fixture is caught', () => {
  const record = (at) => ({ boundary: 'during commit', kind: 'dead', fault: { at }, validated: { at: 10, passed: true }, revalidated: { at: 20, passed: true },
    commit: { from: 100, effective: 260, reloaded: 900, to: 950 }, candidateTried: 4,
    recovery: { detected: 1000, routed: { from: 1100, to: 1700 }, confirmed: true, addon: { status: 200, role: 'contributor' }, denied: 404 },
    visits: [{ at: 50, identity: 'A' }, { at: 1800, identity: 'A' }], addon: { running: 'sha256:p', pinned: 'sha256:p' }, held: { turns: 1, boardStream: true, conversationStream: true },
    witness: { outcome: 'fell back', lines: 6, reads: { 'answered by the candidate': 2, 'fell back': 4 } }, fellBack: 3 });
  assert.equal(faultBoundary(record(100)), 'during commit', 'landed inside the commit by its two ends');
  const early = failedCandidate(record(100));
  assert.equal(early.verdict, 'fail');
  assert.match(early.reason, /^the fault landed 160 ms before the commit took effect, so the commit was not tested$/);
  assert.equal(caught(early).verdict, 'pass');
  assert.equal(failedCandidate(record(400)).verdict, 'pass');
  // A commit whose effect was not recorded (evidence before it) is judged as before.
  assert.equal(failedCandidate({ ...record(100), commit: { from: 100, reloaded: 900, to: 950 } }).verdict, 'pass');
});

