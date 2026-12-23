import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capabilities, capabilityGroups, capabilitySlices, capabilityAdrs, findCapabilities, capabilityHref } from '../lib/engine-capabilities.mjs';

// Settings › Everything the Engine can do (#3707): every row of the inventory's part 2, each at its home or held by its
// decision, with no row left partly shown after the closing Surfaces and operations slice.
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
    ['botRoom', 'browser', 'checkpoints', 'codeWork', 'commandsRun', 'desktop', 'egress', 'emergencyStop', 'gateways', 'kanbanAlerts', 'liveChrome', 'localModels', 'mcpFilters', 'meetings', 'pairing', 'plugins', 'snapshots', 'subAgentRouting', 'swarm', 'ttsFiles', 'vault', 'writeApproval']);
});

// #3707, the closing Surfaces and operations slice: every row is shown at a home or held with its decision. No row is
// partly shown and no slice is left to come.
test('the closing slice leaves no row partly shown: every capability is shown at its home or held with its decision', () => {
  assert.deepEqual(capabilitySlices, []);
  assert.ok(!capabilities.some(row => row.state === 'partly'));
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
  // Held rows name their decision; the ones whose Engine route is missing are held by the closing slice's ADR 0076.
  for (const [id, adr] of [
    ['emergencyStop', '0076'], ['egress', '0076'], ['checkpoints', '0076'], ['snapshots', '0076'],
    ['localModels', '0076'], ['subAgentRouting', '0076'], ['swarm', '0076'],
    ['pairing', '0036'], ['kanbanAlerts', '0036'], ['meetings', '0040'],
  ]) {
    assert.equal(at(id).state, 'held', id);
    assert.equal(at(id).adr, adr, id);
    assert.equal(capabilityHref(at(id).home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/tools#held-' + id, id);
  }
  assert.ok(words['capAdr.0076'], 'the closing slice ADR is named in the catalogue');
});

// #4130: the pets box left Your profile, so its row says by itself that gtmworks does not show them and opens nowhere.
test('the pets row says gtmworks does not show them, with no home and no link', () => {
  const pets = capabilities.find(item => item.id === 'pets');
  assert.equal(pets.state, 'off');
  assert.equal(pets.home, undefined);
  assert.equal(letters(pets.note), 'gtmworks does not show the Engine’s pets, achievements or skins; it keeps one calm look.');
  assert.equal(capabilityHref(pets.home, { slug: 'acme', role: 'owner', installOwner: true, main: 'm1' }), undefined);
  assert.ok(words.capOff);
});

const letters = key => words[key];

test('the Tools and safety and Models rows that waited on the closing slice now open or name their decision', () => {
  const at = id => capabilities.find(item => item.id === id);
  for (const id of ['webBackend', 'connections', 'approvalPolicy', 'urlSafety', 'moa', 'compression', 'personality', 'timeZone', 'promptCaching', 'video', 'limits']) assert.equal(at(id).state, 'shown', id);
  for (const id of ['liveChrome', 'vault', 'codeWork']) assert.equal(at(id).state, 'held', id);
  for (const id of ['emergencyStop', 'egress', 'checkpoints', 'localModels', 'subAgentRouting', 'swarm']) assert.equal(at(id).adr, '0076', id);
  assert.equal(capabilityHref(at('approvalPolicy').home, { slug: 'acme', role: 'viewer', main: 'm1' }), '/c/acme/agents/m1/tools#sa-h');
  assert.equal(capabilityHref(at('urlSafety').home, { slug: 'acme', role: 'manager', main: 'm1' }), '/c/acme/agents/m1/tools#sn-h');
  assert.equal(capabilityHref(at('webBackend').home, { slug: 'acme', role: 'owner', main: 'm1' }), '/c/acme/settings?section=tools');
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

test('the Agent\'s Tools tab names every held capability with its decision, at the anchor its row opens', async () => {
  const { heldAnchor } = await import('../lib/engine-capabilities.mjs');
  const place = JSON.parse(readFileSync(new URL('../lib/messages/areas/agents-place.en.json', import.meta.url), 'utf8'));
  for (const row of capabilities.filter(item => item.state === 'held')) {
    assert.match(place[`agentsPlaceHeld.${row.id}`] ?? '', new RegExp(`ADR ${row.adr}`), row.id);
    assert.deepEqual(row.home, { agent: 'tools', anchor: heldAnchor(row.id) });
  }
});
