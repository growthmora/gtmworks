import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockLoopTriage, statusAfter, statusLeft } from '../lib/kanban-lifecycle.mjs';

// #1971: the Engine hands a Card to a person when its Agent blocks for the same cause twice (hermes_cli/kanban_db.py
// _route_block, event `block_loop_detected`). The status it leaves the Card in is `triage`, as the Engine's board shows,
// and the replay marks it so a restore tells that question from an idea a person put in triage.
test('a block loop leaves a Card in triage, marked apart from an idea', () => {
 assert.equal(statusAfter.block_loop_detected, 'triage');
 assert.equal(statusLeft({ kind: 'block_loop_detected' }, 'running'), blockLoopTriage);
 assert.equal(statusLeft({ kind: 'claimed' }, null), 'running');
 assert.equal(statusLeft({ kind: 'unblocked' }, blockLoopTriage), 'ready', 'a person answering lets the Card go on');
 assert.equal(statusLeft({ kind: 'commented' }, 'blocked'), 'blocked', 'a note moves the Card nowhere');
});
