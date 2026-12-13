// A person's own voice preferences (#1481): the choices the approved design offers (design-reference-conversation/
// 4-voice.html LIMITS, PAUSES, SOUNDS), each null when the person has none, so the Agent profile's own value holds
// (Omar, 2026-12-05). The longest recording governs their dictation; the turn's end and the thinking sound their live
// voice conversations.
export const longestRecordings = Object.freeze([30, 60, 120, 300]);
export const turnEnds = Object.freeze([0.5, 1, 1.5, 2.5]);
export const thinkingSounds = Object.freeze(['none', 'tick', 'hum']);

/** @typedef {{longestRecording:number|null,turnEnd:number|null,thinkingSound:'none'|'tick'|'hum'|null}} VoicePreferences */

const pick = (value, allowed, read) => {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  const parsed = read(value);
  return allowed.includes(parsed) ? { ok: true, value: parsed } : { ok: false, value: null };
};

/** Three raw values (a form's strings or a row's) as preferences, or null when any is not one the design offers.
 * @param {{longestRecording?:unknown,turnEnd?:unknown,thinkingSound?:unknown}} raw @returns {VoicePreferences|null} */
export function voicePreferencesOf(raw) {
  const longest = pick(raw?.longestRecording, longestRecordings, Number);
  const turn = pick(raw?.turnEnd, turnEnds, Number);
  const sound = pick(raw?.thinkingSound, thinkingSounds, String);
  if (!longest.ok || !turn.ok || !sound.ok) return null;
  return { longestRecording: longest.value, turnEnd: turn.value, thinkingSound: /** @type {any} */ (sound.value) };
}

/** A `people` row's three columns as preferences; a value the database somehow holds outside the list is no override.
 * @param {{voice_longest_recording?:unknown,voice_turn_end?:unknown,voice_thinking_sound?:unknown}|null|undefined} row @returns {VoicePreferences} */
export function voicePreferencesFromRow(row) {
  const one = (value, allowed, read) => pick(value, allowed, read).value;
  return { longestRecording: one(row?.voice_longest_recording, longestRecordings, Number), turnEnd: one(row?.voice_turn_end, turnEnds, Number),
    thinkingSound: /** @type {any} */ (one(row?.voice_thinking_sound, thinkingSounds, String)) };
}

/** The read of a person's own row as the page's preferences, or null when it failed: a save sends all three, so choices
 * drawn over values never read would clear the others. A read that finds no row is no override.
 * @param {{data?:Parameters<typeof voicePreferencesFromRow>[0],error?:unknown}} read @returns {VoicePreferences|null} */
export function voicePreferencesRead(read) {
  return read?.error ? null : voicePreferencesFromRow(read?.data);
}

/** Whether two sets of preferences hold the same three choices: the page drawn again brings a new object each time (#3121).
 * @param {VoicePreferences} a @param {VoicePreferences} b @returns {boolean} */
export function sameVoicePreferences(a, b) {
  return a.longestRecording === b.longestRecording && a.turnEnd === b.turnEnd && a.thinkingSound === b.thinkingSound;
}
