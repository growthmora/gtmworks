import test from 'node:test';
import assert from 'node:assert/strict';
import { agency, reviewer } from './ui-words.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';

// Nobody outside a Company's Members enters it and the reviewer Role is gone (ADR 0012), so no interface string names
// an Agency or a reviewer (the terms: tests/ui-words.mjs).
const forbidden=[agency.en,reviewer.en];

function agencyTerms(messages) {
 return Object.entries(messages).flatMap(([key,value])=>forbidden.some(term=>term.test(key)||term.test(value))?[`${key}: ${value}`]:[]);
}

test('the terms are found where they occur and nowhere else',()=>{
 assert.deepEqual(agencyTerms({a:'Agency owner',b:'All agencies',c:'Current reviewer',d:'Reviewers',reviewer:'Role'}).length,5);
 assert.deepEqual(agencyTerms({a:'Review decision',b:'Review',c:'Agent',d:'Awaiting review'}),[]);
});

test('no catalogue string mentions an Agency or a reviewer',()=>{
 assert.deepEqual(agencyTerms(appMessages),[]);
});
