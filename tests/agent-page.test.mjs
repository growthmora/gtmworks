import test from 'node:test';
import assert from 'node:assert/strict';
import { agentPageTabs, pickAgentPageTab, agentPageHref, agentPageAddress } from '../lib/agent-page.mjs';

// #3707 (design-reference-layout: app/agents.js AG.tabs): one Agent's page has nine tabs, in this order, for every Role.
test('an Agent\'s page has the nine tabs of the design, in its order', () => {
  assert.deepEqual(agentPageTabs, ['activity', 'tasks', 'files', 'memory', 'routines', 'tools', 'learning', 'log', 'settings']);
});

test('an unknown or missing tab opens Activity', () => {
  assert.equal(pickAgentPageTab('memory'), 'memory');
  assert.equal(pickAgentPageTab('settings'), 'settings');
  assert.equal(pickAgentPageTab(undefined), 'activity');
  assert.equal(pickAgentPageTab('advanced'), 'activity');
  assert.equal(pickAgentPageTab('constructor'), 'activity');
});

test('the address of the list, an Agent and one of its tabs; Activity is the Agent\'s own address', () => {
  assert.equal(agentPageHref('aleem'), '/c/aleem/agents');
  assert.equal(agentPageHref('aleem', 'a1'), '/c/aleem/agents/a1');
  assert.equal(agentPageHref('aleem', 'a1', 'activity'), '/c/aleem/agents/a1');
  assert.equal(agentPageHref('aleem', 'a1', 'memory'), '/c/aleem/agents/a1/memory');
  assert.equal(agentPageHref('aleem', 'a 1', 'log'), '/c/aleem/agents/a%201/log');
});

test('an address reads back to its Agent and tab; a third part or an unknown tab is no page', () => {
  assert.deepEqual(agentPageAddress(undefined), { agent: null, tab: 'activity' });
  assert.deepEqual(agentPageAddress([]), { agent: null, tab: 'activity' });
  assert.deepEqual(agentPageAddress(['a1']), { agent: 'a1', tab: 'activity' });
  assert.deepEqual(agentPageAddress(['a1', 'tools']), { agent: 'a1', tab: 'tools' });
  assert.equal(agentPageAddress(['a1', 'nope']), null);
  assert.equal(agentPageAddress(['a1', 'tools', 'x']), null);
});
