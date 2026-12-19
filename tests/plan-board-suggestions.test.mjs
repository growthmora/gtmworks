import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsOf, ruleName, triggerOf, triggerWithActions } from '../addons/plan-board/rules.mjs';
import { ruleOverviewVideo } from '../addons/plan-board/public/rule-video.mjs';
import { suggestionMade, suggestionName, suggestionsOf } from '../addons/plan-board/public/suggestions.mjs';

// The Automation panel's Suggestions (#2595, spec #2350), the page's side without a browser: each is a rule the store
// accepts and keeps as it is written, so the board's own rule reads as "Added" once it is made; which board's lists it
// is drawn from; and that a rule's name or clock is no part of being the suggestion. tests/plan-board-automation-more.spec.ts
// makes each in a browser.
const lists=[{id:'aaaaaaaa-0000-4000-8000-000000000001',name:'Ideas'},{id:'aaaaaaaa-0000-4000-8000-000000000002',name:'Review'},{id:'aaaaaaaa-0000-4000-8000-000000000003',name:'Done'}];
const words={suggestionDueName:'Due in 2 days once moved into {0}',suggestionFinishedName:'Move finished cards to {0}',suggestionSortName:'Sort {0} by due date every morning'};
const say=(name,...values)=>words[name].replace(/\{(\d+)\}/g,(_,at)=>values[Number(at)]);
/** What the store keeps of a suggestion: its trigger and actions as it checks them. */
const kept=suggestion=>{
 const did=actionsOf(suggestion.actions);
 return {...triggerWithActions(triggerOf(suggestion.trigger),did)};
};

test('a board of three lists is offered three suggestions, drawn from its lists, each a rule the store keeps as written (#2595)',()=>{
 const suggestions=suggestionsOf(lists,'Africa/Cairo');
 assert.deepEqual(suggestions.map(one=>one.key),['due','finished','sort']);
 assert.deepEqual(suggestions.map(one=>one.list.name),['Review','Done','Ideas']);
 for(const suggestion of suggestions) {
  const rule=kept(suggestion);
  assert.deepEqual(rule,{trigger:suggestion.trigger,actions:suggestion.actions},suggestion.key);
  assert.ok(suggestionMade(suggestion,[rule]),`${suggestion.key} is Added once the store's rule exists`);
  assert.equal(ruleName(suggestionName(suggestion,say)),suggestionName(suggestion,say));
 }
});

test('a board of one list names it in each, and a board with none is offered nothing (#2595)',()=>{
 const [only]=lists;
 assert.deepEqual(suggestionsOf([only],'UTC').map(one=>one.list.id),[only.id,only.id,only.id]);
 assert.deepEqual(suggestionsOf([],'UTC'),[]);
});

test('a suggestion is Added by a rule of its trigger and actions alone: not by its name, nor its clock, nor a rule that differs (#2595)',()=>{
 const [due,finished,sort]=suggestionsOf(lists,'Africa/Cairo');
 const onAnotherClock=suggestionsOf(lists,'Asia/Tokyo');
 const rules=[{name:'Anything I called it',...kept(onAnotherClock[0])}];
 assert.ok(suggestionMade(due,rules));
 assert.ok(!suggestionMade(finished,rules));
 assert.ok(!suggestionMade(sort,rules));
 // The same trigger with other actions is another rule; so is the same actions on another list.
 assert.ok(!suggestionMade(due,[{trigger:due.trigger,actions:[{do:'complete',on:true}]}]));
 assert.ok(!suggestionMade(sort,[{trigger:{...sort.trigger,list:lists[1].id},actions:sort.actions}]));
 // Deleted, it is addable again.
 assert.ok(!suggestionMade(due,[]));
});

test('the name a suggestion makes its rule is at most 100 characters, whatever its list is called (#2595)',()=>{
 const [due]=suggestionsOf([{id:lists[0].id,name:'L'.repeat(300)}],'UTC');
 assert.equal([...suggestionName(due,say)].length,100);
 assert.equal(ruleName(suggestionName(due,say)).length,100);
});

test('the overview of rules is the Automation guide under the install\'s own repository, and nowhere where the install tells of none (#3704)',()=>{
 assert.equal(ruleOverviewVideo('https://example.test/someone/gtmworks'),'https://example.test/someone/gtmworks/blob/main/docs/plan-board-automation.md');
 assert.equal(ruleOverviewVideo('https://example.test/someone/gtmworks/'),'https://example.test/someone/gtmworks/blob/main/docs/plan-board-automation.md');
 assert.equal(ruleOverviewVideo(''),null);
 assert.equal(ruleOverviewVideo(undefined),null);
});
