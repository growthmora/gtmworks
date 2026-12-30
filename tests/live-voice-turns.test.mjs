import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStopPhrase, turnDetector } from '../lib/live-voice-turns.mjs';

// #1496: a live voice conversation hears the person's turns from the microphone's level, as Hermes Desktop's voice loop
// does (apps/desktop lib/voice-barge-in.ts, use-voice-conversation.ts): a turn starts on sustained speech and ends after
// the person's pause; while the Agent speaks, only speech louder than its own voice through the speaker counts.
// `feed` hears one level every 50 ms for `ms` and gives back what the detector said, with when.
function feed(detector, at, level, ms, playing = false) {
  const said = [];
  for (let end = at.now + ms; at.now < end; at.now += 50) {
    const heard = detector.hear(level, at.now, { playing });
    if (heard) said.push([heard, at.now]);
  }
  return said;
}

test('a turn starts on sustained speech and ends after the person\'s pause', () => {
  const detector = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  assert.deepEqual(feed(detector, at, 0.005, 500), [], 'a quiet room is no turn');
  const started = feed(detector, at, 0.2, 1000);
  assert.equal(started.length, 1);
  assert.equal(started[0][0], 'start');
  assert.ok(started[0][1] - 500 <= 400, 'it starts within about 300 ms of speech');
  const ended = feed(detector, at, 0.005, 1500);
  assert.equal(ended.length, 1);
  assert.equal(ended[0][0], 'end');
  assert.ok(Math.abs(ended[0][1] - 1500 - 1000) <= 100, 'it ends one pause after the last speech');
});

test('a short sound is no turn, and a dip between words does not end one', () => {
  const detector = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  feed(detector, at, 0.005, 500);
  assert.deepEqual(feed(detector, at, 0.3, 100), [], 'a click');
  assert.deepEqual(feed(detector, at, 0.005, 500), []);
  assert.equal(feed(detector, at, 0.2, 600)[0][0], 'start');
  assert.deepEqual(feed(detector, at, 0.005, 600), [], 'a pause shorter than the turn\'s end');
  assert.deepEqual(feed(detector, at, 0.2, 400), []);
  assert.equal(feed(detector, at, 0.005, 1200)[0][0], 'end');
});

test('while the Agent speaks, its voice through the speaker is no turn, and louder speech interrupts it', () => {
  const detector = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  feed(detector, at, 0.005, 500);
  assert.deepEqual(feed(detector, at, 0.06, 1500, true), [], 'the speaker\'s bleed');
  const barge = feed(detector, at, 0.3, 600, true);
  assert.equal(barge[0][0], 'start');
});

test('the same levels while quiet start a turn', () => {
  const detector = turnDetector({ turnEnd: 0.5 });
  const at = { now: 0 };
  feed(detector, at, 0.005, 500);
  assert.equal(feed(detector, at, 0.06, 600)[0][0], 'start');
});

test('reset forgets a turn in progress, so a muted turn never ends by itself', () => {
  const detector = turnDetector({ turnEnd: 0.5 });
  const at = { now: 0 };
  feed(detector, at, 0.005, 500);
  feed(detector, at, 0.2, 600);
  detector.reset();
  assert.deepEqual(feed(detector, at, 0.005, 1500), []);
  assert.equal(detector.speaking(), false);
});

// Stop phrases: the whole utterance, punctuation and case set aside, optionally addressed ("ok stop"), so "stop the
// campaign" still goes to the Agent. The Engine's default (null here) is Hermes Desktop's own English list; an empty
// list turns spoken stop off; a list of the profile's own replaces it, in any language.
test('a stop phrase is the whole utterance', () => {
  assert.equal(isStopPhrase('Stop.', null), true);
  assert.equal(isStopPhrase('  okay, stop!  ', null), true);
  assert.equal(isStopPhrase("That's all", null), true);
  assert.equal(isStopPhrase('Goodbye', null), true);
  assert.equal(isStopPhrase('stop the campaign for Tidewater', null), false);
  assert.equal(isStopPhrase('', null), false);
  assert.equal(isStopPhrase('stop', []), false, 'spoken stop turned off');
  assert.equal(isStopPhrase('basta.', ['basta', 'genug']), true);
  assert.equal(isStopPhrase('stop', ['basta']), false, 'a list of its own replaces the English one');
});

test('a person who talks as the conversation opens is heard: speech never counts as the room\'s quiet', () => {
  const detector = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  const said = feed(detector, at, 0.2, 1200);
  assert.equal(said.length, 1);
  assert.equal(said[0][0], 'start');
  assert.ok(said[0][1] <= 800, 'it starts once the room has been listened to, about 300 ms on');
  assert.equal(feed(detector, at, 0.005, 1500)[0][0], 'end');
});

test('a person who talks softly as the conversation opens is heard once they pause, and a noisy room is still no turn', () => {
  const soft = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  feed(soft, at, 0.05, 500);
  feed(soft, at, 0.005, 300);
  const started = feed(soft, at, 0.05, 600);
  assert.deepEqual(started.map(([heard]) => heard), ['start'], 'soft speech after a pause between words starts a turn');

  const noisy = turnDetector({ turnEnd: 1 });
  const room = { now: 0 };
  assert.deepEqual(feed(noisy, room, 0.02, 3000), [], 'steady room noise never starts a turn');
});

test('a soft voice that runs on from the first moment, with no pause, is heard', () => {
  const detector = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  const said = feed(detector, at, 0.08, 2000);
  assert.deepEqual(said.map(([heard]) => heard), ['start'], 'one utterance that starts as the conversation opens');
  assert.equal(feed(detector, at, 0.005, 1500)[0][0], 'end');
});

test('a soft voice after an opening as loud as a quiet room allows is heard', () => {
  const detector = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  assert.deepEqual(feed(detector, at, 0.025, 400), []);
  assert.deepEqual(feed(detector, at, 0.08, 1000).map(([heard]) => heard), ['start']);
});

test('a voice only twice the quiet room the opening learnt is heard, and that quiet itself is no turn', () => {
  const detector = turnDetector({ turnEnd: 1 });
  const at = { now: 0 };
  assert.deepEqual(feed(detector, at, 0.025, 400), []);
  assert.deepEqual(feed(detector, at, 0.025, 2000), [], 'the room\'s own quiet');
  assert.deepEqual(feed(detector, at, 0.05, 1000).map(([heard]) => heard), ['start']);
});
