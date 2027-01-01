import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsOf, triggerOf, triggerWithActions } from '../addons/plan-board/rules.mjs';
import { answerRule, answersUnrouted, enteringList, ruleSets, setLeaves, setRules, setSends, setWrong } from '../addons/plan-board/public/rule-sets.mjs';
import { suggestionMade } from '../addons/plan-board/public/suggestions.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// The ready-made sets of rules (#5841), the page's side without a browser: each makes the rules of the ticket's table on
// whatever lists the person maps it to, each a rule the store keeps as written; which answers of a reviewer no rule of a
// board moves a card for; and which rules act on a card that enters a list. tests/plan-board-review-rules.spec.ts adds
// each in a browser.
const id=n=>`aaaaaaaa-0000-4000-8000-00000000000${n}`, board='bbbbbbbb-0000-4000-8000-000000000001';
const lists=[1,2,3,4].map(n=>({id:id(n)}));
const {en}=cataloguesOf('addons/plan-board/messages');
/** A rule as the store keeps it, on. */
const kept=({trigger,actions},more={})=>({enabled:true,stopped:null,...triggerWithActions(triggerOf(trigger),actionsOf(actions)),...more});
const set=key=>ruleSets.find(one=>one.key===key);
const enters=(list,act)=>({trigger:{kind:'card',event:'added',list,by:'anyone'},actions:[act]});
const moves=(event,from,to)=>({trigger:{kind:'card',event,list:from,by:'anyone'},actions:[{do:'move',list:to,at:'bottom'}]});
const only=rules=>rules.map(({trigger,actions})=>({trigger,actions}));

test('each ready-made set makes the rules of its row, on the lists it was mapped to and no other (#5841)',()=>{
 assert.deepEqual(ruleSets.map(one=>one.key),['content','team','client']);
 assert.deepEqual(only(setRules(set('content'),{review:id(3),scheduled:id(1),changes:id(2)})),
  [enters(id(3),{do:'submitContent'}),moves('contentAccepted',id(3),id(1)),moves('contentChanges',id(3),id(2))]);
 assert.deepEqual(only(setRules(set('team'),{done:id(2)})),[enters(id(2),{do:'complete',on:true})]);
 assert.deepEqual(only(setRules(set('client'),{client:id(1),approved:id(4)})),[enters(id(1),{do:'submitContent'}),moves('contentAccepted',id(1),id(4))]);
 for(const one of ruleSets) {
  const chosen=Object.fromEntries(one.parts.map((part,at)=>[part,id(at+1)]));
  for(const rule of setRules(one,chosen)) {
   assert.ok(suggestionMade(rule,[kept(rule)]),`${one.key}: the store keeps ${rule.name} as it is written`);
   assert.ok(en[rule.name],`${rule.name} has its words`);
  }
  for(const word of [`ruleSet_${one.key}`,...one.parts.map(part=>`ruleSetPart_${part}`)]) assert.ok(en[word],word);
 }
});

test('a set that sends to review says which answers it leaves, and makes a rule for each one given a list (#5841)',()=>{
 assert.deepEqual(ruleSets.map(one=>[one.key,setSends(one),setLeaves(one)]),[['content',true,['rejected']],['team',false,[]],['client',true,['changes','rejected']]]);
 const chosen={review:id(3),scheduled:id(1),changes:id(2)};
 assert.deepEqual(only(setRules(set('content'),chosen,{rejected:id(4)})).at(-1),moves('contentRejected',id(3),id(4)));
 assert.equal(setRules(set('content'),chosen,{rejected:''}).length,3);
});

test('a set needs a list for each part, and two parts are never one list (#5841)',()=>{
 assert.equal(setWrong(set('content'),{review:id(1),scheduled:id(2)}),'missing');
 assert.equal(setWrong(set('content'),{review:id(1),scheduled:id(1),changes:id(2)}),'same');
 assert.equal(setWrong(set('content'),{review:id(1),scheduled:id(2),changes:id(3)},{rejected:id(1)}),'same');
 assert.equal(setWrong(set('content'),{review:id(1),scheduled:id(2),changes:id(3)},{rejected:id(3)}),null);
 assert.equal(setWrong(set('team'),{done:id(1)}),null);
});

test('an answer is unrouted until a rule that is on moves the card for it, from wherever it is or from every list that sends (#5841)',()=>{
 const all=['accepted','changes','rejected'], reviewer='dddddddd-0000-4000-8000-000000000001', left=rules=>answersUnrouted(rules,lists,board,reviewer);
 assert.deepEqual(left([]),all);
 const accepted=answerRule('accepted',id(1));
 assert.deepEqual(left([kept(accepted)]),['changes','rejected']);
 // Off, stopped, moving nowhere, or to a list that is gone, it moves no card.
 assert.deepEqual(left([kept(accepted,{enabled:false})]),all);
 assert.deepEqual(left([kept(accepted,{stopped:'leftBoard'})]),all);
 assert.deepEqual(left([kept({...accepted,actions:[{do:'complete',on:true}]})]),all);
 assert.deepEqual(left([kept(answerRule('accepted',id(9)))]),all);
 assert.deepEqual(left([kept({...accepted,actions:[{do:'move',board:'cccccccc-0000-4000-8000-000000000001',list:id(9),at:'top'}]})]),['changes','rejected']);
 // One that hears everyone but the reviewer, or somebody else alone, never hears an answer.
 const by=who=>kept({...accepted,trigger:{...accepted.trigger,by:who}}), someone='dddddddd-0000-4000-8000-000000000002';
 for(const who of [`except:${reviewer}`,someone]) assert.deepEqual(left([by(who)]),all);
 for(const who of [reviewer,`except:${someone}`]) assert.deepEqual(left([by(who)]),['changes','rejected']);
 // One list's own rule is enough while that list alone sends, and not once another does.
 const sends=n=>kept(enters(id(n),{do:'submitContent'})), ofOne=kept(moves('contentAccepted',id(1),id(2)));
 assert.deepEqual(left([sends(1),ofOne]),['changes','rejected']);
 assert.deepEqual(left([sends(1),sends(3),ofOne]),all);
 assert.deepEqual(left([kept(enters(null,{do:'submitContent'})),ofOne]),all);
 // The content set, as added, leaves the rejection alone; given a list for it, nothing.
 const chosen={review:id(3),scheduled:id(1),changes:id(2)};
 assert.deepEqual(left(setRules(set('content'),chosen).map(one=>kept(one))),['rejected']);
 assert.deepEqual(left(setRules(set('content'),chosen,{rejected:id(4)}).map(one=>kept(one))),[]);
});

test('the triggers of a card entering a list are that list\'s and those of any (#5841)',()=>{
 const here=kept(enters(id(1),{do:'submitContent'})), anywhere=kept(enters(null,{do:'complete',on:true})), other=kept(enters(id(2),{do:'join'}));
 const on=list=>[here,anywhere,other,kept(moves('contentAccepted',id(1),id(2)))].filter(rule=>enteringList(rule.trigger,list));
 assert.deepEqual(on(id(1)),[here,anywhere]);
 assert.deepEqual(on(id(3)),[anywhere]);
});
