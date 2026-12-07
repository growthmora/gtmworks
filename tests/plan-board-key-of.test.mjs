import assert from 'node:assert/strict';
import test from 'node:test';
import { keyOf } from '../addons/plan-board/public/key-of.mjs';

// #1391, #1877: the key a board shortcut is read as, by what it writes and, on an Arabic keyboard, by its place.

test('`/` is read by what it writes, and by its place on an Arabic keyboard (#1877)',()=>{
 assert.equal(keyOf({key:'/',code:'Slash'}),'/');
 // QWERTZ writes `/` with Shift and 7.
 assert.equal(keyOf({key:'/',code:'Digit7'}),'/');
 assert.equal(keyOf({key:'ظ',code:'Slash'}),'/');
 // `?` is Shift with `/`: the shortcuts list's key, not the search's.
 assert.equal(keyOf({key:'?',code:'Slash'}),'?');
 assert.equal(keyOf({key:'؟',code:'Slash'}),'?');
 // AZERTY writes `!` where `/` is on others: it is what it writes.
 assert.equal(keyOf({key:'!',code:'Slash'}),'!');
});

test('the filter\'s letters are read by their place on an Arabic keyboard, and by what they write on AZERTY (#1877)',()=>{
 assert.equal(keyOf({key:'ب',code:'KeyF'}),'f');
 assert.equal(keyOf({key:'ض',code:'KeyQ'}),'q');
 assert.equal(keyOf({key:'ء',code:'KeyX'}),'x');
 assert.equal(keyOf({key:'F',code:'KeyF'}),'f');
 // On AZERTY Q is where A is on others, and A where Q is.
 assert.equal(keyOf({key:'q',code:'KeyA'}),'q');
 assert.equal(keyOf({key:'a',code:'KeyQ'}),'a');
});

test('the marks and digits keep what they were read as (#1391)',()=>{
 assert.equal(keyOf({key:'<',code:'Comma'}),',');
 assert.equal(keyOf({key:'و',code:'Comma'}),',');
 assert.equal(keyOf({key:'&',code:'Digit1'}),'1');
 assert.equal(keyOf({key:'é',code:'Digit2'}),'2');
 assert.equal(keyOf({key:'ö',code:'Semicolon'}),'ö');
 // QWERTZ writes `+` where `]` is on others: still the board menu's `]`, as before #1877.
 assert.equal(keyOf({key:'+',code:'BracketRight'}),']');
 assert.equal(keyOf({key:'Enter',code:'Enter'}),'Enter');
});
