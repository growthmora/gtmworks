import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDeletedBoards } from '../lib/whiteboards/image-drops.mjs';
import { copyBoardImages, copyImages, putImage, readImage } from '../lib/whiteboards/images.mjs';
import { largestImage } from '../lib/whiteboards/image-rules.mjs';

// #5052 (ADR 0092): the images on whiteboards. The bucket is stood in for by a map, and each board by who the database says reads it
// and changes it (supabase/tests/whiteboards.sql proves that part); the real store is walked by whiteboards-things.spec.ts.
const id = (/** @type {number} */ at) => `40000000-0000-4000-8000-${String(at).padStart(12, '0')}`; const [mine, shared, closed, elsewhere] = [id(1), id(2), id(3), id(4)]; const company = id(90);
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
/** @type {any} One person's own session: `mine` they change, `shared` they read, `closed` is not there for them, `elsewhere` is another Company's. */
const db = { rpc: async (/** @type {string} */ name, /** @type {any} */ { b }) => name !== 'whiteboard_changes' || ![mine, shared, elsewhere].includes(b) ? { data: null, error: { code: 'P0002', message: 'whiteboardNotFound' } } : { data: { board: { id: b, company: b === elsewhere ? id(91) : company, edits: b !== shared }, items: b === mine ? [{ id: id(60), kind: 'image', data: { image: id(50) } }, { id: id(61), kind: 'note', data: {} }] : [], seq: 1 }, error: null } };
const store = () => { const kept = new Map(); const bucket = {
 upload: async (/** @type {string} */ at, /** @type {any} */ bytes) => { kept.set(at, bytes); return { error: null }; }, download: async (/** @type {string} */ at) => kept.has(at) ? { data: new Blob([kept.get(at)]), error: null } : { data: null, error: { message: 'Object not found' } },
 copy: async (/** @type {string} */ from, /** @type {string} */ to) => { if (kept.has(to)) return { error: { message: 'The resource already exists' } }; if (!kept.has(from)) return { error: { message: 'Object not found' } }; kept.set(to, kept.get(from)); return { error: null }; },
 list: async (/** @type {string} */ folder) => ({ data: [...kept.keys()].filter(at => at.startsWith(`${folder}/`)).map(at => ({ name: at.split('/')[1] })), error: null }), remove: async (/** @type {string[]} */ all) => { for (const at of all) kept.delete(at); return { error: null }; } };
 return { kept, service: { storage: { from: (/** @type {string} */ name) => { assert.equal(name, 'whiteboards'); return bucket; } } } }; };

test('an image is put by whoever may change the board, and read by whoever may read it, and by nobody else', async () => {
 const { kept, service } = store(); const put = await putImage(db, { board: mine, bytes: png, service }); assert.ok('image' in put); assert.deepEqual([...kept.keys()], [`${mine}/${put.image}`]);
 const read = await readImage(db, { board: mine, image: put.image, service }); assert.ok(read && 'file' in read); assert.equal(read.file.size, png.length);
 kept.set(`${closed}/${id(50)}`, png); kept.set(`${shared}/${id(51)}`, png);
 const refused = await readImage(db, { board: closed, image: id(50), service }); assert.ok(refused && 'error' in refused); assert.equal(refused.error.message, 'whiteboardNotFound'); assert.ok('file' in (await readImage(db, { board: shared, image: id(51), service }) ?? {}));
 for (const [board, why] of [[closed, 'whiteboardNotFound'], [shared, 'whiteboardReadOnly']]) { const no = await putImage(db, { board, bytes: png, service }); assert.ok('error' in no); assert.equal(no.error.message, why); } assert.equal(kept.size, 3);
 assert.equal(await readImage(db, { board: mine, image: `../${closed}/${id(50)}`, service }), null);
});

test('what an image is, is read from its bytes: another kind, or one too large, is refused', async () => {
 const { kept, service } = store(); const large = new Uint8Array(largestImage + 1); large.set(png);
 for (const bytes of [new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), new TextEncoder().encode('%PDF-1.7'), large, new Uint8Array()]) { const no = await putImage(db, { board: mine, bytes, service }); assert.ok('error' in no); assert.equal(no.error.message, 'whiteboardImageInvalid'); }
 assert.equal(kept.size, 0);
});

test('an image goes to another board only for a person who reads the first and changes the second, in one Company', async () => {
 const { kept, service } = store(); kept.set(`${shared}/${id(51)}`, png); kept.set(`${closed}/${id(52)}`, png); const copy = (/** @type {string} */ from, /** @type {string} */ board, images = [id(51)]) => copyImages(db, { board, from, images, service });
 assert.deepEqual(await copy(shared, mine), { images: [id(51)] }); assert.ok(kept.has(`${mine}/${id(51)}`)); assert.deepEqual(await copy(shared, mine), { images: [id(51)] }, 'pasted again, it is there'); assert.deepEqual(await copy(shared, mine, [id(59)]), { images: [] });
 for (const [from, to] of [[closed, mine], [mine, shared], [shared, elsewhere], [shared, closed]]) assert.ok('error' in await copy(from, to), `${from} to ${to}`); assert.ok('error' in await copyImages(db, { board: mine, from: shared, images: ['../x'], service })); assert.equal(kept.size, 3);
});

test('a copied board brings its images; the images of a board deleted for good go, and its line stays until none can still arrive', async () => {
 const { kept, service } = store(); kept.set(`${shared}/${id(50)}`, png); await copyBoardImages(db, shared, mine, service); assert.ok(kept.has(`${mine}/${id(50)}`));
 let lines = [{ board_id: mine, dropped_at: new Date(0).toISOString() }]; const worker = { storage: service.storage, from: (/** @type {string} */ table) => { assert.equal(table, 'whiteboard_image_drops'); return { select: () => ({ order: () => ({ limit: async () => ({ data: lines, error: null }) }) }), delete: () => ({ eq: async (/** @type {string} */ _, /** @type {string} */ board) => { lines = lines.filter(line => line.board_id !== board); return { error: null }; } }) }; } };
 assert.equal(await emptyDeletedBoards(worker, { now: () => 1000 }), 1); assert.deepEqual([...kept.keys()], [`${shared}/${id(50)}`]); await emptyDeletedBoards(worker, { now: () => 1000 }); assert.equal(lines.length, 1); await emptyDeletedBoards(worker, { now: () => 11 * 60 * 1000 }); assert.equal(lines.length, 0);
});
