import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRedo, isUndo, undoHistory } from '../lib/composer-undo.mjs';

// #1468 (A11), the box's own undo, as Hermes Desktop's composer keeps it (composer/undo-history.ts).
const at = (text, caret = text.length) => ({ text, caret });
test('typing within 600 ms is one step; a pause, or an edit that is not typing, opens the next', () => {
 let now = 0; const history = undoHistory(() => now);
 history.record(at(''), { typed: true }); now += 100;
 history.record(at('h'), { typed: true }); now += 100;
 history.record(at('hi'), { typed: true }); now += 700;
 history.record(at('hi there'), { typed: true }); now += 100;
 history.record(at('hi there!'));
 assert.deepEqual(history.undo(at('hi there! :)')), at('hi there!'));
 assert.deepEqual(history.undo(at('hi there!')), at('hi there'));
 assert.deepEqual(history.undo(at('hi there')), at(''));
 assert.equal(history.undo(at('')), null);
 assert.deepEqual(history.redo(at('')), at('hi there'));
});

test('a new edit after an undo drops what could be redone, and a reset forgets everything', () => {
 const history = undoHistory(() => 0);
 history.record(at('a')); history.record(at('ab'));
 assert.deepEqual(history.undo(at('abc')), at('ab'));
 history.record(at('ab'));
 assert.equal(history.redo(at('abX')), null);
 history.reset();
 assert.equal(history.undo(at('abX')), null);
});

// #1501: a chip taken off with the text unchanged is its own step, so an undo gives the chip back and keeps the words.
test('an edit that changes only the references picked with "@" is a step of its own', () => {
 const history = undoHistory(() => 0); const picked = [{ kind: 'file', value: 'brief.md' }]; const none = [];
 history.record({ ...at('hi'), references: picked });
 history.record({ ...at('hi'), references: none });
 assert.deepEqual(history.undo({ ...at('hi'), references: none }), { ...at('hi'), references: none });
 assert.deepEqual(history.undo({ ...at('hi'), references: none }), { ...at('hi'), references: picked });
});

test('Ctrl or Cmd with Z undoes; with Shift, or Ctrl+Y, redoes; an Arabic keyboard is read by the key\'s place', () => {
 const key = (key, more = {}) => ({ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...more });
 assert.ok(isUndo(key('z', { ctrlKey: true })));
 assert.ok(isUndo(key('z', { metaKey: true })));
 assert.ok(isUndo(key('ئ', { ctrlKey: true, code: 'KeyZ' })));
 assert.ok(!isUndo(key('z')));
 assert.ok(!isUndo(key('z', { ctrlKey: true, altKey: true })));
 // AZERTY: the key in Z's place is W, and its own letter wins.
 assert.ok(!isUndo(key('w', { ctrlKey: true, code: 'KeyZ' })));
 assert.ok(isRedo(key('Z', { ctrlKey: true, shiftKey: true })));
 assert.ok(isRedo(key('ئ', { metaKey: true, shiftKey: true, code: 'KeyZ' })));
 assert.ok(isRedo(key('y', { ctrlKey: true })));
 assert.ok(!isRedo(key('y', { metaKey: true })));
 assert.ok(!isRedo(key('z', { ctrlKey: true })));
});
