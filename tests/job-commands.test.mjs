import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandList } from '../lib/composer-mentions.mjs';
import * as mentions from '../lib/composer-mentions.mjs';

// #159 listed a job command beside "/agent" for each Agent a Member sees that was made from a ready-made role. #1097
// switched an Agent's template off with its readers: its only writer is a function nothing calls, so no Agent has a
// role, and the Commands are "/agent" alone.
test('the composer\'s Commands are "/agent" alone, and no job command is listed or read from a message (#1097)', () => {
 assert.deepEqual(commandList().map(({ command, label, agent }) => [command, label, agent]), [['/agent', 'plusCommandAgent', undefined]]);
 assert.equal('jobCommandIn' in mentions, false);
});
