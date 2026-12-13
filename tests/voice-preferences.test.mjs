import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameVoicePreferences, voicePreferencesOf, voicePreferencesFromRow, voicePreferencesRead, longestRecordings, turnEnds, thinkingSounds } from '../lib/voice-preferences.mjs';

// #1481: a Member's own voice preferences are the approved design's choices, each null when the person chose none, so
// the Agent profile's own value holds (Omar, 2026-12-05).
test('the choices are the approved design\'s, and an empty value is no override', () => {
  assert.deepEqual([...longestRecordings], [30, 60, 120, 300]);
  assert.deepEqual([...turnEnds], [0.5, 1, 1.5, 2.5]);
  assert.deepEqual([...thinkingSounds], ['none', 'tick', 'hum']);
  assert.deepEqual(voicePreferencesOf({ longestRecording: '120', turnEnd: '1.5', thinkingSound: 'hum' }), { longestRecording: 120, turnEnd: 1.5, thinkingSound: 'hum' });
  assert.deepEqual(voicePreferencesOf({ longestRecording: '', turnEnd: '', thinkingSound: '' }), { longestRecording: null, turnEnd: null, thinkingSound: null });
  assert.deepEqual(voicePreferencesOf({}), { longestRecording: null, turnEnd: null, thinkingSound: null });
});

test('a value the design does not offer is refused whole, never saved in part', () => {
  for (const raw of [{ longestRecording: '45' }, { longestRecording: '600' }, { turnEnd: '3' }, { turnEnd: 'soon' }, { thinkingSound: 'bell' }, { longestRecording: '30', thinkingSound: 'TICK' }])
    assert.equal(voicePreferencesOf(raw), null, JSON.stringify(raw));
});

test('a row reads as its overrides, and anything outside the choices as none', () => {
  assert.deepEqual(voicePreferencesFromRow({ voice_longest_recording: 30, voice_turn_end: '0.5', voice_thinking_sound: 'tick' }), { longestRecording: 30, turnEnd: 0.5, thinkingSound: 'tick' });
  assert.deepEqual(voicePreferencesFromRow(null), { longestRecording: null, turnEnd: null, thinkingSound: null });
  assert.deepEqual(voicePreferencesFromRow({ voice_longest_recording: 45, voice_turn_end: 9, voice_thinking_sound: 'bell' }), { longestRecording: null, turnEnd: null, thinkingSound: null });
});

test('a failed read of the row is no preferences at all, so nothing is drawn to save over them; no row is no override', () => {
  assert.equal(voicePreferencesRead({ data: null, error: { message: 'connection lost' } }), null);
  assert.equal(voicePreferencesRead({ data: { voice_longest_recording: 30 }, error: { message: 'late' } }), null);
  assert.deepEqual(voicePreferencesRead({ data: null, error: null }), { longestRecording: null, turnEnd: null, thinkingSound: null });
  assert.deepEqual(voicePreferencesRead({ data: { voice_longest_recording: 60, voice_turn_end: 1, voice_thinking_sound: 'hum' }, error: null }), { longestRecording: 60, turnEnd: 1, thinkingSound: 'hum' });
});

test('two sets of preferences are the same when their three choices are (#3121)', () => {
  const one = { longestRecording: 120, turnEnd: 1.5, thinkingSound: 'hum' };
  assert.equal(sameVoicePreferences(one, { ...one }), true);
  for (const change of [{ longestRecording: null }, { turnEnd: 2.5 }, { thinkingSound: 'tick' }]) assert.equal(sameVoicePreferences(one, { ...one, ...change }), false);
});
