import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipStored } from '../lib/zip-stored.mjs';
import { archiveOf } from '../lib/plan-board-gate.mjs';

// The workspace export with its attachments (#3704): the Add-on names the archive's entries, the gate writes the ZIP
// from the Company's stored files (lib/plan-board-gate.mjs archiveOf, lib/zip-stored.mjs).

/** The entries of a stored ZIP, read back by its central directory. @param {Buffer} zip */
function entriesOf(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(end + 10), start = zip.readUInt32LE(end + 16);
  const found = new Map();
  for (let at = start, n = 0; n < count; n++) {
    assert.equal(zip.readUInt32LE(at), 0x02014b50);
    const size = zip.readUInt32LE(at + 20), nameLength = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    assert.equal(zip.readUInt16LE(local + 8), 0, 'stored, not compressed');
    found.set(name, zip.subarray(dataAt, dataAt + size).toString('utf8'));
    at += 46 + nameLength;
  }
  return found;
}
const zipOf = async entries => { const chunks = []; for await (const chunk of zipStored(entries)) chunks.push(chunk); return Buffer.concat(chunks); };

test('an archive holds its JSON and each stored file the Company has, a file gone left out (#3704)', async () => {
  const company = '10000000-0000-4000-8000-000000000001';
  const files = { 'aaaaaaaa-0000-4000-8000-000000000001': 'brief text', 'aaaaaaaa-0000-4000-8000-000000000002': null };
  /** @type {string[]} */
  const read = [];
  const reading = async (from, id) => { read.push(`${from}/${id}`); const body = files[id]; return body == null ? null : new Response(body); };
  const zip = await zipOf(archiveOf(company, { texts: [{ name: 'RS-Learning.json', text: '{"boards":[]}' }],
    files: [{ name: 'attachments/Content-Calendar/7-brief.txt', file: 'AAAAAAAA-0000-4000-8000-000000000001' }, { name: 'attachments/gone.txt', file: 'aaaaaaaa-0000-4000-8000-000000000002' }] }, { reading }));
  assert.deepEqual([...entriesOf(zip)], [['RS-Learning.json', '{"boards":[]}'], ['attachments/Content-Calendar/7-brief.txt', 'brief text']]);
  // Read from the Company's own folder alone, by the id in lower case.
  assert.deepEqual(read, [`${company}/aaaaaaaa-0000-4000-8000-000000000001`, `${company}/aaaaaaaa-0000-4000-8000-000000000002`]);
});

test('an archive leaves out a name that would leave its folder and a file id of another shape (#3704)', async () => {
  const reading = async () => new Response('x');
  const named = [...archiveOf('c', { texts: [{ name: '../escape.json', text: 'x' }, { name: '/abs.json', text: 'x' }, { name: 'ok.json', text: 'x' }],
    files: [{ name: 'a//b', file: 'aaaaaaaa-0000-4000-8000-000000000001' }, { name: 'files/x', file: 'not-an-id' }, { name: 'files/./x', file: 'aaaaaaaa-0000-4000-8000-000000000001' }] }, { reading })];
  assert.deepEqual(named.map(one => one.name), ['ok.json']);
});
