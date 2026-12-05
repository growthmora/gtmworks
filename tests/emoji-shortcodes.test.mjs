import { test } from 'node:test';
import assert from 'node:assert/strict';
import shortcodes from 'emojibase-data/en/shortcodes/emojibase.json' with { type: 'json' };
import { completedShortcode, emojiTableOf } from '../lib/emoji-shortcodes.mjs';

// #1468 (A17), Hermes Desktop's `:shortcode:` (composer/hooks/use-emoji-completions.ts): the box turns a shortcode
// into its emoji once its closing colon is typed, from the emojibase shortcodes Hermes ships.
test('a shortcode completed under the caret is found, with where it starts and ends', () => {
 assert.deepEqual(completedShortcode(':smile:', 7), { start: 0, end: 7, code: 'smile' });
 assert.deepEqual(completedShortcode('hello :+1:', 10), { start: 6, end: 10, code: '+1' });
 assert.deepEqual(completedShortcode('a :red_heart: b', 13), { start: 2, end: 13, code: 'red_heart' });
 assert.deepEqual(completedShortcode(':Smile:', 7), { start: 0, end: 7, code: 'smile' });
});

test('a time, a ratio or a word with colons is left alone', () => {
 assert.equal(completedShortcode('10:30:45', 6), null);
 assert.equal(completedShortcode('10:30:', 6), null);
 assert.equal(completedShortcode('ratio a:b:', 10), null);
 assert.equal(completedShortcode('https://x:smile:', 16), null);
 assert.equal(completedShortcode(':smile', 6), null);
 assert.equal(completedShortcode('::', 2), null);
 assert.equal(completedShortcode(':two words:', 11), null);
 // Only the text before the caret counts: a shortcode further on is not the one being typed.
 assert.equal(completedShortcode(':smile: more', 9), null);
});

test('in Arabic text a shortcode after a space is found, one glued to a word is not', () => {
 assert.deepEqual(completedShortcode('مرحبا :smile:', 13), { start: 6, end: 13, code: 'smile' });
 assert.equal(completedShortcode('مرحبا:smile:', 12), null);
 // A word ending in a vowel sign (a combining mark) is still a word.
 assert.equal(completedShortcode('ب\u0650:smile:', 9), null);
 assert.deepEqual(completedShortcode('(:smile:', 8), { start: 1, end: 8, code: 'smile' });
});

test('the table gives the emoji of each shortcode, drawn as an emoji, and nothing for an unknown one', () => {
 const table = emojiTableOf(shortcodes);
 assert.equal(table.get('smile'), '😄');
 assert.equal(table.get('+1'), '👍');
 assert.equal(table.get('thumbsup'), '👍');
 // A symbol whose code point alone draws as text is given the emoji form.
 assert.equal(table.get('heart'), '❤\ufe0f');
 assert.equal(table.get('hole'), '🕳\ufe0f');
 assert.equal(table.get('copyright'), '©\ufe0f');
 // One that draws as an emoji by itself is left as it is.
 assert.equal(table.get('coffee'), '☕');
 assert.equal(table.get('hash'), '#️⃣');
 assert.equal(table.get('100'), '💯');
 assert.equal(table.get('not_an_emoji'), undefined);
});
