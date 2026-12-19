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
