import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capabilities, capabilityGroups, capabilitySlices, capabilityAdrs, findCapabilities, capabilityHref } from '../lib/engine-capabilities.mjs';

// Settings › Everything the Engine can do (#3707): every row of the inventory's part 2, each at its home, held by its
// decision, or partly shown with the slice that finishes it.
const words = JSON.parse(readFileSync(new URL('../lib/messages/engine-capabilities.en.json', import.meta.url), 'utf8'));
const t = key => words[key] ?? key;
const inventory = readFileSync(new URL('../design-reference-layout/inventory/AGENTS-HERMES.md', import.meta.url), 'utf8');

test('the list has one row for each capability of the inventory, under its eight headings, each named in the catalogue', () => {
  const part2 = inventory.slice(inventory.indexOf('## Part 2'), inventory.indexOf('### Decisions'));
  const rows = part2.split('\n').filter(line => line.startsWith('| ') && !line.startsWith('| **') && !line.startsWith('| Hermes capability'));
  assert.equal(rows.length, 102);
  assert.equal(capabilities.length, 102);
  assert.equal(capabilityGroups.length, 8);
  assert.equal(new Set(capabilities.map(row => row.id)).size, 102);
  for (const [group] of capabilityGroups) assert.ok(words[`capGroup.${group}`], group);
  for (const row of capabilities) assert.ok(words[`cap.${row.id}`], row.id);
});

test('a held row names its decision, a partly shown row the slice that finishes it, and a shown row neither', () => {
  for (const row of capabilities) {
    if (row.state === 'held') assert.ok(capabilityAdrs.includes(row.adr), row.id);
    else assert.equal(row.adr, undefined, row.id);
    if (row.state === 'partly') assert.ok(capabilitySlices.includes(row.slice), row.id);
    else assert.equal(row.slice, undefined, row.id);
  }
  for (const adr of capabilityAdrs) assert.ok(words[`capAdr.${adr}`], adr);
  for (const slice of capabilitySlices) assert.ok(words[`capSlice.${slice}`], slice);
  assert.deepEqual(capabilities.filter(row => row.state === 'held').map(row => row.id).sort(),
    ['botRoom', 'browser', 'codeWork', 'commandsRun', 'desktop', 'gateways', 'liveChrome', 'localModels', 'mcpFilters', 'plugins', 'ttsFiles', 'vault', 'writeApproval']);
});

// #3707, the Tools and safety slice: its rows open where they live, the three that work only through the Engine's disk or
// its browser toolset are held by their decision, and the three the pinned Engine offers in no form that works here wait on
// the closing slice (Omar's call, asked on #3707).
test('the Tools and safety slice leaves no row partly shown on it: each opens where it lives or names its decision', () => {
  assert.ok(!capabilitySlices.includes('tools'));
  const at = id => capabilities.find(item => item.id === id);
  for (const id of ['webBackend', 'connections', 'approvalPolicy', 'urlSafety']) assert.equal(at(id).state, 'shown', id);
  assert.deepEqual(['liveChrome', 'vault', 'codeWork'].map(id => at(id).adr), ['0042', '0042', '0018']);
  for (const id of ['emergencyStop', 'egress', 'checkpoints']) assert.equal(at(id).slice, 'surfaces', id);
  assert.equal(capabilityHref(at('approvalPolicy').home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/tools#sa-h');
  assert.equal(capabilityHref(at('urlSafety').home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/tools#sn-h');
  assert.equal(capabilityHref(at('webBackend').home, { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=tools');
});

// #3707, the Models slice: its rows open where they live, local models are held by ADR 0018 (they run on the Engine's own
// machine and disk), and the two that need the Conversation or a decision of Omar's wait on the closing slice.
test('the Models slice leaves no row partly shown on it: each opens where it lives or names its decision', () => {
  assert.ok(!capabilitySlices.includes('models'));
  const at = id => capabilities.find(item => item.id === id);
  for (const id of ['moa', 'compression', 'personality', 'timeZone', 'promptCaching', 'video', 'limits']) assert.equal(at(id).state, 'shown', id);
  assert.equal(at('localModels').adr, '0018');
  for (const id of ['chatModel', 'subAgentRouting']) assert.equal(at(id).slice, 'surfaces', id);
  assert.equal(capabilityHref(at('personality').home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/settings#aw-pers-h');
  assert.equal(capabilityHref(at('promptCaching').home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/settings#aw-ctx-h');
  assert.equal(capabilityHref(at('video').home, { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=tools');
  assert.equal(capabilityHref(at('limits').home, { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=models');
});

// #3707, the Routines slice: its five rows are shown where they live, and no row waits on it any more.
test('the Routines slice leaves no row partly shown: each of its rows opens where it lives', () => {
  assert.ok(!capabilitySlices.includes('routines'));
  const at = id => capabilities.find(item => item.id === id);
  for (const id of ['jobTiming', 'jobDelivery', 'watchers', 'blueprints', 'loops']) assert.equal(at(id).state, 'shown', id);
  assert.equal(capabilityHref(at('blueprints').home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/settings?section=routines');
  assert.equal(capabilityHref(at('loops').home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/routines#dp-rt-chat-h');
  assert.equal(capabilityHref(at('watchers').home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/routines');
});

test('Archive idle conversations opens the Conversations group of the main Agent’s Settings tab', () => {
  const row = capabilities.find(item => item.id === 'autoArchive');
  assert.equal(capabilityHref(row.home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/settings#set-h-conversations');
});

test('a home opens only for a reader whose Role opens it', () => {
  const at = id => capabilities.find(item => item.id === id).home;
  assert.equal(capabilityHref(at('providers'), { slug: 'acme', role: 'contributor', main: 'm1' }), '/c/acme/settings?section=models');
  // The tools' keys are an Administrator's alone, so a Manager reads where the row lives with no way in.
  assert.equal(capabilityHref(at('webSearch'), { slug: 'acme', role: 'manager', main: 'm1' }), undefined);
  assert.equal(capabilityHref(at('webSearch'), { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=tools');
  // Every Engine setting is an Administrator's; anyone else reaches the Agent's Settings tab.
  assert.equal(capabilityHref(at('configEditor'), { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/agents/m1/settings?view=advanced');
  assert.equal(capabilityHref(at('configEditor'), { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/settings');
  assert.equal(capabilityHref(at('memory'), { slug: 'acme', role: 'owner', main: null }), undefined);
  assert.equal(capabilityHref(at('kanban'), { slug: 'acme', role: 'contributor', main: 'm1' }), '/c/acme/work/kanban');
});

test('a search keeps the rows whose name or heading holds every word typed', () => {
  assert.deepEqual(findCapabilities('archive idle', t).map(([group, rows]) => [group, rows.map(row => row.id)]), [['sessions', ['autoArchive']]]);
  // A heading's name keeps every row under it.
  assert.deepEqual(findCapabilities('voice', t).map(([group, rows]) => [group, rows.length]), [['voice', 4]]);
  assert.equal(findCapabilities('', t).flatMap(([, rows]) => rows).length, 102);
  assert.deepEqual(findCapabilities('nothing like this', t), []);
});

test('the Agent\'s Tools tab names every held capability with its decision, at the anchor its row opens', async () => {
  const { heldAnchor } = await import('../lib/engine-capabilities.mjs');
  const place = JSON.parse(readFileSync(new URL('../lib/messages/areas/agents-place.en.json', import.meta.url), 'utf8'));
  for (const row of capabilities.filter(item => item.state === 'held')) {
    assert.match(place[`agentsPlaceHeld.${row.id}`] ?? '', new RegExp(`ADR ${row.adr}`), row.id);
    assert.deepEqual(row.home, { agent: 'tools', anchor: heldAnchor(row.id) });
  }
});
