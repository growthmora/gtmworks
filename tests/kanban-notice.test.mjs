import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isKanbanNotice, kanbanNotices } from '../lib/kanban-notice.mjs';

const kanbanNotice=text=>kanbanNotices(text)[0]??null;

// The pinned Engine's wake text (locales/en.yaml gateway.kanban.wake.message, with its guidance after it).
const wake=(status,title='Facebook post: a certificate in Excel',extra='')=>`[kanban] Task t_45be8db8 ${status}.\nTitle: ${title}\nAssignee: @ads\nBoard: default\n\nCheck the result or decide the next step.${extra}\n\nThis is an automatic task-status notification, not a request to decompose the task again.`;

test('the Engine\'s Kanban notice is read as its Task, its title and what happened to it (#2882)', () => {
 assert.deepEqual(kanbanNotice(wake('crashed (worker exited); dispatcher will retry')),{task:'t_45be8db8',title:'Facebook post: a certificate in Excel',state:'crashed'});
 for(const [status,state] of [['completed','completed'],['gave up (retries exhausted)','gaveUp'],['timed out; dispatcher will retry','timedOut'],['blocked; needs attention','blocked'],
  ['handed off for review; the implementation is done','review'],['review requested changes (BLOCK); implementation is not approved','changes'],
  ['routed to triage after repeated blocks; orchestration attention needed','triage']]) assert.equal(kanbanNotice(wake(status))?.state,state,status);
 assert.equal(kanbanNotice(wake('completed','Plan the week','\nResult: Done, three posts drafted.'))?.title,'Plan the week');
});

test('a notice of several events draws the first the Engine named, and a status the pinned Engine does not word reads as changed', () => {
 assert.equal(kanbanNotice(wake('completed, blocked; needs attention'))?.state,'completed');
 assert.equal(kanbanNotice(wake('status changed'))?.state,'changed');
});

test('a notice that says the Engine gave up says that alone, wherever it names it: no try follows (#5018)', () => {
 for(const status of ['gave up (retries exhausted), crashed (worker exited); dispatcher will retry','crashed (worker exited); dispatcher will retry, gave up (retries exhausted)',
  'timed out; dispatcher will retry, gave up (retries exhausted)']) assert.deepEqual(kanbanNotices(wake(status)).map(each=>each.state),['gaveUp'],status);
 // A private Conversation gets a line for each event of the Task.
 const [over,crash]=['✖ [default] @ag-1 Kanban t_1 gave up after repeated spawn failures','✖ [default] @ag-1 Kanban t_1 worker crashed (pid gone); dispatcher will retry'];
 for(const lines of [[over,crash],[crash,over],[crash,crash,over]]) assert.deepEqual(kanbanNotices(lines.join('\n')).map(each=>[each.task,each.state]),[['t_1','gaveUp']]);
 assert.deepEqual(kanbanNotices(`${crash}\n${over.replace('t_1','t_2')}`).map(each=>[each.task,each.state]),[['t_1','crashed'],['t_2','gaveUp']]);
});

test('any other words are no notice', () => {
 assert.equal(kanbanNotice('Write the plan'),null);
 assert.equal(isKanbanNotice('Tell me about [kanban] Task t_1 completed.'),false);
 assert.equal(isKanbanNotice(wake('completed')),true);
});

test('the same news in the words a private Conversation gets it in, one line for each Task (#4787, docs/engine-probes/ask-a-colleague.md)', () => {
 const who='✔ [default] @ag-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb Kanban t_199ac3a9';
 assert.deepEqual(kanbanNotices(`${who} done — Course logo\nThe logo is blue`),[{task:'t_199ac3a9',title:'Course logo',state:'completed'}]);
 assert.deepEqual(kanbanNotices('⏸ [default] @ag-1 Kanban t_1 blocked: which blue?\n✔ Kanban t_2 done — Post\n✖ @ag-2 Kanban t_3 gave up after repeated spawn failures\nno key\n✖ Kanban t_4 worker crashed (pid gone); dispatcher will retry\n⏱ Kanban t_5 timed out (max_runtime=60s); will retry\n🔄 Kanban t_6 → review\n🔄 Kanban t_7 → ready')
  .map(each=>[each.task,each.title,each.state]),[['t_1','','blocked'],['t_2','Post','completed'],['t_3','','gaveUp'],['t_4','','crashed'],['t_5','','timedOut'],['t_6','','review'],['t_7','','changed']]);
 assert.ok(isKanbanNotice(who+' done — x'));
 for(const own of ['✔ done','Kanban t_1 done — x','I saw this: ✔ Kanban t_1 done — x','✔ Kanban board looks good']) { assert.equal(isKanbanNotice(own),false,own); assert.deepEqual(kanbanNotices(own),[]); }
});
