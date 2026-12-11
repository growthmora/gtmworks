import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationTitle, sessionTitle } from '../lib/conversation-title.mjs';

// One rule names a Conversation in the sidebar, its own page's head and All conversations (#155, #673). No Conversation
// is named by a morning's day since Good morning became a Routine (#1030).
test('a Conversation is named by its first line, else its first file, else its Agent', () => {
  assert.equal(conversationTitle({ body: 'Plan the launch\nwith numbers', file: 'brief.png', agent: 'Lead' }), 'Plan the launch');
  assert.equal(conversationTitle({ body: '', file: 'brief.png', agent: 'Lead' }), 'brief.png');
  assert.equal(conversationTitle({ body: null, file: null, agent: 'Lead' }), 'Lead');
});

// A sidebar row drawn before the Engine's list holds its session is named by its Agent, which no session gave (#2839).
test('a sidebar row named by its Agent gives no session title, and one named otherwise gives it', () => {
  assert.equal(sessionTitle({ title: 'Lead', agentName: 'Lead' }), null);
  assert.equal(sessionTitle({ title: 'Launch plan', agentName: 'Lead' }), 'Launch plan');
});
