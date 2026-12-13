import { expect, test } from 'vitest';
import { sessionAheadOfLive, type Asking } from '@/app/conversation/engine-run';
import type { ConversationMessage } from '@/lib/conversations';

// #3225: one question is one card. The live read's card and the session read's copy of the same question can reach the page
// in either order: the Engine writes that it stopped waiting (or took the answer) to the session, and tells the socket. A
// read that lands first holds the copy settled while the live card is still open; the thread then draws the copy only
// (app/conversation/transcript.tsx). A live settle that lands first settles the live card, whose copy the thread hides
// (its rule for a settled live card), so this rule stays out of it.
const at = '2026-12-13T09:41:00Z';
const person = (id: number, body: string): ConversationMessage => ({ id, author: 'person', author_name: 'Omar', body, created_at: at });
const copy = (id: number, question: string, state: 'open' | 'closed' | 'answered'): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body: '', created_at: at, kind: 'asked',
 cards: [{ kind: 'reply', card: state === 'answered' ? { id, kind: 'question', title: question, question, choices: ['Cairo', 'Giza'], multiple: false, state, answer: 'Cairo' } : { id, kind: 'question', title: question, question, choices: ['Cairo', 'Giza'], multiple: false, state } }] });
const live = (text: string, before: number, settled = false): Asking => ({ card: { kind: 'question', run: 'turn-2', id: 'req-1', text, choices: ['Cairo', 'Giza'], multiple: false }, settled: settled ? { kind: 'question', id: 'req-1', closed: true } : null, at: null, partsBefore: before });

test('a read that holds the live question settled before the socket says so is ahead: the copy is drawn, not the live card', () => {
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'closed')], live('Which city?', 0))).toBe(true);
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'answered')], live('Which city?', 0))).toBe(true);
});

test('the other order: a live card already settled, or a copy the read holds open, is the live card\'s to draw', () => {
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'closed')], live('Which city?', 0, true))).toBe(false);
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'open')], live('Which city?', 0))).toBe(false);
 expect(sessionAheadOfLive([person(1, 'Pick a city')], live('Which city?', 0)), 'a read that has not seen the question yet').toBe(false);
});

test('an earlier question in the same words, answered, is not the live card\'s copy: both are drawn', () => {
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'answered')], live('Which city?', 1))).toBe(false);
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'answered'), copy(3, 'Which city?', 'closed')], live('Which city?', 1))).toBe(true);
 expect(sessionAheadOfLive([copy(2, 'Which city?', 'closed'), person(3, 'Pick a city')], live('Which city?', 0)), 'a copy before the person\'s last message is an older Turn\'s').toBe(false);
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'answered'), { ...person(3, 'Giza, actually'), steer: true }, copy(4, 'Which city?', 'closed')], live('Which city?', 1)), 'a steer inside the Turn does not move where its questions are counted from').toBe(true);
});

test('a card of several parts is ahead only once the read holds every part settled', () => {
 const parts: Asking = { ...live('City?', 0), card: { kind: 'question', run: 'turn-2', id: 'req-1', text: 'City?', choices: [], multiple: false, parts: [{ text: 'City?', choices: [], multiple: false }, { text: 'Day?', choices: [], multiple: false }] } };
 expect(sessionAheadOfLive([person(1, 'Plan'), copy(2, 'City?', 'closed')], parts)).toBe(false);
 expect(sessionAheadOfLive([person(1, 'Plan'), copy(2, 'City?', 'closed'), copy(3, 'Day?', 'closed')], parts)).toBe(true);
});

test('a card whose place in its Turn is not known (recovered after gtmworks started again) is never hidden for a copy', () => {
 const recovered: Asking = { card: live('Which city?', 0).card, settled: null, at: null };
 expect(sessionAheadOfLive([person(1, 'Pick a city'), copy(2, 'Which city?', 'answered')], recovered)).toBe(false);
});

test('a read whose last person message is not the followed Turn\'s, an earlier Turn\'s read not yet caught up, holds none of its copies', () => {
 const earlier = [{ ...person(1, 'Pick a city'), row: 1 }, copy(2, 'Which city?', 'answered')];
 expect(sessionAheadOfLive(earlier, live('Which city?', 0), 5)).toBe(false);
 expect(sessionAheadOfLive([...earlier, { ...person(3, 'Pick again'), row: 5 }, copy(4, 'Which city?', 'closed')], live('Which city?', 0), 5)).toBe(true);
});
