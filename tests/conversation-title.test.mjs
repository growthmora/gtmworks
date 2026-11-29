import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationTitle } from '../lib/conversation-title.mjs';

// One rule names a Conversation in the sidebar, its own page's head and All conversations (#155, #673). No Conversation
// is named by a morning's day since Good morning became a Routine (#1030).
test('a Conversation is named by its first line, else its first file, else its Agent', () => {
  assert.equal(conversationTitle({ body: 'Plan the launch\nwith numbers', file: 'brief.png', agent: 'Lead' }), 'Plan the launch');
  assert.equal(conversationTitle({ body: '', file: 'brief.png', agent: 'Lead' }), 'brief.png');
  assert.equal(conversationTitle({ body: null, file: null, agent: 'Lead' }), 'Lead');
});
