import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offeredChoices } from '../lib/conversations.ts';

// The Engine's own permission request (#163): the buttons a person sees are the choices their Role may send, within
// the ones the Engine offered, in the reference's order. The stored-card tests that shared this file left with the
// tables that held those cards (#1059); this behavior is the live turn's and stays.
/** @type {Extract<import('../lib/conversations.ts').ReplyCard,{kind:'permission'}>} */
const card={id:8,kind:'permission',title:'delete the old exports',description:'delete the old exports',command:'rm -r exports',choices:['once','always','deny'],state:'open'};

test('the buttons are the choices the person\'s role may send that the Engine offered, in the reference\'s order',()=>{
 assert.deepEqual(offeredChoices(card,['once','always','deny']),['deny','always','once'],'an Owner or a Manager');
 assert.deepEqual(offeredChoices(card,['once','deny']),['deny','once'],'a Contributor');
 assert.deepEqual(offeredChoices(card,[]),[],'a Viewer');
 assert.deepEqual(offeredChoices({...card,choices:['once','deny']},['once','always','deny']),['deny','once'],'a request the Engine will not keep for later');
});
