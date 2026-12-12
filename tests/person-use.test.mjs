import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personAction, pollHeader } from '../lib/person-use.mjs';

// #2889, ADR 0020: an automatic update waits for a quiet hour, and quiet means no person's action in the app. A request a
// person makes (a message, a click that writes, opening a page) is an action; an open tab that only polls is not.
const request=(method,headers={})=>({method,headers:new Headers(headers)});

test('a click that writes and a message sent are a person\'s action', () => {
 for(const method of ['POST','PUT','PATCH','DELETE']) assert.equal(personAction(request(method,{'sec-fetch-mode':'cors'})),true,method);
 // A server action is a POST from the page.
 assert.equal(personAction(request('POST',{'next-action':'abc'})),true);
});

test('opening a page is a person\'s action, typed, reloaded or followed from outside the app', () => {
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate','sec-fetch-dest':'document'})),true);
 // A page followed inside the app reaches the middleware as a page's fetch, its Next headers taken off: the page says
 // it moved with a POST of its own (lib/install-use.tsx), which is use.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'cors','sec-fetch-dest':'empty'})),false);
 assert.equal(personAction(request('POST',{'sec-fetch-mode':'cors'})),true);
});

test('an open tab that only polls is not use', () => {
 // A page's POST on a timer following a sign-in until it is connected says it is a poll.
 assert.equal(personAction(request('POST',{'sec-fetch-mode':'cors',[pollHeader]:'1'})),false);
 // A page's own reads on a timer: fetch GETs, the conversation's stream, a HEAD.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'cors','sec-fetch-dest':'empty'})),false);
 assert.equal(personAction(request('GET',{accept:'text/event-stream'})),false);
 assert.equal(personAction(request('HEAD',{'sec-fetch-mode':'navigate'})),false);
 // The browser's own prefetch of a page a link may lead to.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate','sec-purpose':'prefetch'})),false);
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate',purpose:'prefetch'})),false);
 // A frame or an image the page loads is not a page opened.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate','sec-fetch-dest':'iframe'})),false);
 assert.equal(personAction(request('GET',{'sec-fetch-dest':'image'})),false);
});
