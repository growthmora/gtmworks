import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isKanbanNotice, kanbanNotice } from '../lib/kanban-notice.mjs';

// The pinned Engine's wake text (locales/en.yaml gateway.kanban.wake.message, with its guidance after it).
const wake=(status,title='بوست فيسبوك: شهادة كورس Excel',extra='')=>`[kanban] Task t_45be8db8 ${status}.\nTitle: ${title}\nAssignee: @ads\nBoard: default\n\nCheck the result or decide the next step.${extra}\n\nThis is an automatic task-status notification, not a request to decompose the task again.`;

test('the Engine\'s Kanban notice is read as its Task, its title and what happened to it (#2882)', () => {
 assert.deepEqual(kanbanNotice(wake('crashed (worker exited); dispatcher will retry')),{task:'t_45be8db8',title:'بوست فيسبوك: شهادة كورس Excel',state:'crashed'});
 for(const [status,state] of [['completed','completed'],['gave up (retries exhausted)','gaveUp'],['timed out; dispatcher will retry','timedOut'],['blocked; needs attention','blocked'],
  ['handed off for review; the implementation is done','review'],['review requested changes (BLOCK); implementation is not approved','changes'],
  ['routed to triage after repeated blocks; orchestration attention needed','triage']]) assert.equal(kanbanNotice(wake(status))?.state,state,status);
 assert.equal(kanbanNotice(wake('completed','Plan the week','\nResult: Done, three posts drafted.'))?.title,'Plan the week');
});

test('a notice of several events draws the first the Engine named, and a status the pinned Engine does not word reads as changed', () => {
 assert.equal(kanbanNotice(wake('completed, blocked; needs attention'))?.state,'completed');
 assert.equal(kanbanNotice(wake('status changed'))?.state,'changed');
});

test('any other words are no notice', () => {
 assert.equal(kanbanNotice('Write the plan'),null);
 assert.equal(isKanbanNotice('Tell me about [kanban] Task t_1 completed.'),false);
 assert.equal(isKanbanNotice(wake('completed')),true);
});
