import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #163: a Run that asks to allow an action. A note's and a Channel's Runs left with the old board (#846) and the Channel
// run layer (#922); a Conversation's request is the Engine's own.
// The request's words are the Engine's and may name a private file or a customer: the route that takes a press logs
// nothing of what it was sent.
test('the route logs no request body',()=>{
 const route=readFileSync('app/api/conversations/route.ts','utf8');
 assert.equal(route.match(/console\./g),null,'the route writes no log line of its own');
 const failures=route.match(/logActionFailure\([^)]*\)/g)||[];
 assert.ok(failures.includes("logActionFailure('conversation',new Error('Conversation request failed')"),'a failed request is logged as a fixed line');
 for(const failure of failures) assert.match(failure,/^logActionFailure\('conversation',new Error\('[^'`$]*'\)$/,`${failure} logs only fixed text`);
});
