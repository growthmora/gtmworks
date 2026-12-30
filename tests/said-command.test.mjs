import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saidCommand, sayHref } from '../lib/said-command.mjs';

// #3707: an Agent's Learning tab opens a chat with one of the Engine's learning commands written in its box, never sent.
test('only /refine, /learn with what to learn from, and /bundles are ever written in the box', () => {
 assert.equal(saidCommand('refine'),'/refine');
 assert.equal(saidCommand('bundles','ignored'),'/bundles');
 assert.equal(saidCommand('learn','  https://example.com/guide \n and its links '),'/learn https://example.com/guide and its links');
 assert.equal(saidCommand('learn'),'/learn ');
 assert.equal(saidCommand('learn','x'.repeat(900)),`/learn ${'x'.repeat(500)}`);
 for(const other of ['stop','memory','/refine','cron',null,undefined,['refine']]) assert.equal(saidCommand(other,'x'),null,String(other));
});

test('the address adds the command to a chat\'s own address, and what to learn from only to /learn', () => {
 assert.equal(sayHref('/c/rs/conversations/1','refine'),'/c/rs/conversations/1?say=refine');
 assert.equal(sayHref('/c/rs/chat/a','learn','newsletter/ notes'),'/c/rs/chat/a?say=learn&about=newsletter%2F+notes');
 assert.equal(sayHref('/c/rs/chat/a?project=p','bundles','x'),'/c/rs/chat/a?project=p&say=bundles');
});

// #3707, the Routines slice: an Agent's Routines tab opens a chat with /loop, or a regular check-in, started in its box, for the
// person to finish and send, and asks for the Engine's suggested automations with /suggestions.
// Hermes v1 runs a check-in as /loop (#4828): /heartbeat itself runs nothing there.
test('/loop and a regular check-in are started in the box for the person to finish, and /suggestions is written whole', () => {
 assert.equal(saidCommand('loop'),'/loop ');
 assert.equal(saidCommand('heartbeat','ignored'),'/loop --later --forever ');
 assert.equal(saidCommand('suggestions'),'/suggestions');
 assert.equal(sayHref('/c/rs/chat/a','loop'),'/c/rs/chat/a?say=loop');
 assert.equal(sayHref('/c/rs/chat/a','suggestions','x'),'/c/rs/chat/a?say=suggestions');
});

// #4042: the Agent's Activity Conversations opens a chat with Plan first started in its box.
test('Plan first is started in the box', () => {
 assert.equal(saidCommand('plan','ignored'),'/plan ');
 assert.equal(sayHref('/c/rs/conversations/1','plan'),'/c/rs/conversations/1?say=plan');
});
