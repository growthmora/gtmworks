import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capabilities, capabilityGroups, findCapabilities, capabilityHref } from '../lib/engine-capabilities.mjs';

// Settings › Everything the Engine can do (#3707): every row of the inventory's part 2, each at its home or held off
// with its reason.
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

test('a held row gives its reason, and any other row none', () => {
  for (const row of capabilities) {
    if (row.state === 'held') assert.ok(words[`capWhy.${row.why}`], row.id);
    else assert.equal(row.why, undefined, row.id);
  }
  assert.deepEqual(capabilities.filter(row => row.state === 'held').map(row => row.id).sort(),
    ['botRoom', 'browser', 'checkpoints', 'codeWork', 'commandsRun', 'desktop', 'egress', 'emergencyStop', 'gateways', 'kanbanAlerts', 'liveChrome', 'localModels', 'mcpFilters', 'meetings', 'pairing', 'plugins', 'snapshots', 'subAgentRouting', 'swarm', 'ttsFiles', 'vault', 'writeApproval']);
});

// #3707, the closing Surfaces and operations slice: every row is shown at a home or held off with its reason.
test('every capability is shown at its home, held off with its reason, or not shown', () => {
  assert.deepEqual([...new Set(capabilities.map(row => row.state))].sort(), ['held', 'off', 'shown']);
  const at = id => capabilities.find(item => item.id === id);
  // The rows this slice shows open where they live.
  for (const [id, href] of [
    ['planMode', '/c/acme/chat'], ['contextGauge', '/c/acme/chat'], ['chatModel', '/c/acme/chat'],
    ['export', '/c/acme/conversations'], ['webhooks', '/c/acme/agents/m1/tools'],
    ['editors', '/c/acme/settings?section=apps'], ['hooks', '/c/acme/settings?section=hermes'],
    ['quickCommands', '/c/acme/agents/m1/settings#set-h-quick'], ['profiles', '/c/acme/agents'],
    ['insights', '/c/acme/settings?section=usage'], ['logs', '/c/acme/settings?section=hermes'],
    ['doctor', '/c/acme/settings?section=hermes'], ['configEditor', '/c/acme/agents/m1/settings?view=advanced'],
    ['monitoring', '/c/acme/agents/m1/settings?view=advanced'],
    ['training', '/c/acme/settings?section=hermes'],
  ]) {
    assert.equal(at(id).state, 'shown', id);
    assert.equal(capabilityHref(at(id).home, { slug: 'acme', role: 'owner', installOwner: true, main: 'm1' }), href, id);
  }
  // Held rows give their reason; the ones whose Engine route is missing wait on the Engine.
  for (const [id, why] of [
    ['emergencyStop', 'engine'], ['egress', 'engine'], ['checkpoints', 'engine'], ['snapshots', 'engine'],
    ['localModels', 'engine'], ['subAgentRouting', 'engine'], ['swarm', 'engine'],
    ['pairing', 'noChannels'], ['kanbanAlerts', 'noChannels'], ['meetings', 'onePlugin'],
  ]) {
    assert.equal(at(id).state, 'held', id);
    assert.equal(at(id).why, why, id);
    assert.equal(capabilityHref(at(id).home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/tools#held-' + id, id);
  }
});

// #4130: the pets box left Your profile, so its row says they are not shown and opens nowhere.
test('the pets row says they are not shown, with no home and no link', () => {
  const pets = capabilities.find(item => item.id === 'pets');
  assert.equal(pets.state, 'off');
  assert.equal(pets.home, undefined);
  assert.equal(capabilityHref(pets.home, { slug: 'acme', role: 'owner', installOwner: true, main: 'm1' }), undefined);
  assert.ok(words.capOff);
});

test('the Tools and safety and Models rows that waited on the closing slice now open or give their reason', () => {
  const at = id => capabilities.find(item => item.id === id);
  for (const id of ['webBackend', 'connections', 'approvalPolicy', 'urlSafety', 'moa', 'compression', 'personality', 'timeZone', 'promptCaching', 'video', 'limits']) assert.equal(at(id).state, 'shown', id);
  for (const id of ['liveChrome', 'vault', 'codeWork']) assert.equal(at(id).state, 'held', id);
  for (const id of ['emergencyStop', 'egress', 'checkpoints', 'localModels', 'subAgentRouting', 'swarm']) assert.equal(at(id).why, 'engine', id);
  assert.equal(capabilityHref(at('approvalPolicy').home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/tools#sa-h');
  assert.equal(capabilityHref(at('urlSafety').home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/tools#sn-h');
  assert.equal(capabilityHref(at('webBackend').home, { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=tools');
  assert.equal(capabilityHref(at('personality').home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/settings#aw-pers-h');
  assert.equal(capabilityHref(at('promptCaching').home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/settings#aw-ctx-h');
  assert.equal(capabilityHref(at('video').home, { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=tools');
  assert.equal(capabilityHref(at('limits').home, { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=models');
});

// #3707, the Routines slice: its five rows are shown where they live, none held.
test('each Routines row opens where it lives', () => {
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
  // The Engine logs and system page is the install owner's, Administrator alone.
  assert.equal(capabilityHref(at('logs'), { slug: 'acme', role: 'owner', main: 'm1' }), undefined);
  assert.equal(capabilityHref(at('logs'), { slug: 'acme', role: 'owner', installOwner: true, main: 'm1' }), '/c/acme/settings?section=hermes');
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

test('the Agent\'s Tools tab names every held capability, at the anchor its row opens', async () => {
  const { heldAnchor } = await import('../lib/engine-capabilities.mjs');
  const place = JSON.parse(readFileSync(new URL('../lib/messages/areas/agents-place.en.json', import.meta.url), 'utf8'));
  for (const row of capabilities.filter(item => item.state === 'held')) {
    assert.ok(place[`agentsPlaceHeld.${row.id}`], row.id);
    assert.deepEqual(row.home, { agent: 'tools', anchor: heldAnchor(row.id) });
  }
});

// #4459: an ADR number is ours, not something a person reads on the page.
test('no word of the page or of the held list names an ADR', () => {
  const area = JSON.parse(readFileSync(new URL('../lib/messages/areas/agents-place.en.json', import.meta.url), 'utf8'));
  for (const [key, text] of [...Object.entries(words), ...Object.entries(area)]) assert.doesNotMatch(text, /\bADR\b/, key);
});
