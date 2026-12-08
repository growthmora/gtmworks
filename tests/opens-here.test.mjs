import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opensHere } from '../lib/opens-here.ts';

// #1513: one rule for "this press opens the link here, in this tab": a plain left press on a link that asks for
// neither another window nor a download. Whether someone already handled the press is not part of it.
const press = (held = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...held });
const anchor = ({ target = '', download = false } = {}) => ({ target, hasAttribute: name => name === 'download' && download });

test('a plain left press opens the link here, with or without an anchor', () => {
 assert.equal(opensHere(press()), true);
 assert.equal(opensHere(press(), anchor()), true);
});

test('a press with another button, or with any modifier held, does not open the link here', () => {
 assert.equal(opensHere(press({ button: 1 })), false);
 assert.equal(opensHere(press({ button: 2 })), false);
 for (const held of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) assert.equal(opensHere(press({ [held]: true })), false, held);
});

test('a link that asks for another window or a download is left to the browser', () => {
 for (const target of ['_blank', '_top', 'another']) assert.equal(opensHere(press(), anchor({ target })), false, target);
 assert.equal(opensHere(press(), anchor({ download: true })), false);
});

test('a link for this window, named or not, opens here', () => {
 assert.equal(opensHere(press(), anchor({ target: '_self' })), true);
 assert.equal(opensHere(press(), anchor({ target: '' })), true);
});

test('a prevented press still opens here: the helper judges where a press opens, not whether it was already handled', () => {
 assert.equal(opensHere({ ...press(), defaultPrevented: true }, anchor()), true);
});
