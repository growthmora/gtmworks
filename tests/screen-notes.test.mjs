import test from 'node:test';
import assert from 'node:assert/strict';
import { pictureOf, pagePathWithoutSlug, picturePath, pictureShape } from '../lib/screen-notes.mjs';

// #4104: the helper's small rules: a page path loses its Company address, a picture is only one of the three image types
// within 2 MB, and a stored path names the Company's and person's folders.
test('a page path is kept without its Company slug', () => {
 assert.equal(pagePathWithoutSlug('/c/rs-learning/plan/b/1?x=2#h', 'rs-learning'), '/plan/b/1');
 assert.equal(pagePathWithoutSlug('/c/rs-learning', 'rs-learning'), '/');
 assert.equal(pagePathWithoutSlug('/sign-in', 'rs-learning'), '/sign-in');
});
test('a picture is a PNG, JPEG or WebP data URL of at most 2 MB, in its Company and person folders', () => {
 const png = `data:image/png;base64,${Buffer.from([0x89,0x50,0x4e,0x47,1,2,3,4,5]).toString('base64')}`;
 assert.equal(pictureOf(png)?.ext, 'png');
 assert.equal(pictureOf('data:text/plain;base64,aGk='), null);
 const company = '10000000-0000-0000-0000-000000000001', person = '20000000-0000-0000-0000-000000000005';
 const path = picturePath(company, person, `${'a'.repeat(32)}.png`);
 assert.equal(pictureShape(path), true);
 assert.equal(pictureShape(path.replace('.png', '.gif')), false);
});
import { keepScreenNotePictures } from '../lib/screen-note-pictures.mjs';

function fakeDb(notes, drops) {
 const removed = [];
 const chain = (then) => ({ then: (resolve, reject) => Promise.resolve(then).then(resolve, reject) });
 return {
  removed,
  from(table) {
   if (table === 'screen_notes') return {
    select: () => ({ not: () => ({ in: () => ({ order: () => ({ range: (from, to) => chain({ data: notes.filter(note => note.picture).slice(from, to + 1), error: null }) }) }) }) }),
    update: patch => ({ eq: (_one, id) => ({ eq: (_two, picture) => { const note = notes.find(one => one.id === id && one.picture === picture); if (note) Object.assign(note, patch); return chain({ error: null }); } }) }),
   };
   if (table === 'screen_note_picture_drops') return {
    upsert: (row) => { if (!drops.some(one => one.path === row.path)) drops.push(row); return chain({ error: null }); },
    select: () => ({ order: () => ({ limit: () => chain({ data: drops.slice(), error: null }) }) }),
    delete: () => ({ in: (_column, paths) => { for (const path of paths) { const at = drops.findIndex(one => one.path === path); if (at >= 0) drops.splice(at, 1); } return chain({ error: null }); } }),
   };
   throw new Error(`unexpected table ${table}`);
  },
  storage: { from: bucket => ({ remove: async paths => { removed.push({ bucket, paths }); return { error: null }; } }) },
 };
}

// #4104: a live or closed note's picture is let go thirty days after it became so, its words kept; a deleted note's
// picture leaves through the drop list; a recent one stays.
test('pictures leave thirty days after a note is live or closed, and deleted notes drop theirs', async () => {
 const now = new Date('2026-12-22T12:00:00Z');
 const old = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000).toISOString();
 const recent = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
 const notes = [
  { id: '1', state: 'live', live_at: old, closed_at: null, picture: 'c/p/1.png', picture_deleted_at: null },
  { id: '2', state: 'closed', live_at: null, closed_at: recent, picture: 'c/p/2.png', picture_deleted_at: null },
 ];
 const drops = [{ path: 'c/p/3.png', dropped_at: now.toISOString() }];
 const db = fakeDb(notes, drops);
 const count = await keepScreenNotePictures(db, { now: () => now });
 assert.equal(count, 2);
 assert.equal(notes[0].picture, null);
 assert.ok(notes[0].picture_deleted_at);
 assert.equal(notes[1].picture, 'c/p/2.png');
 assert.deepEqual(db.removed, [{ bucket: 'screen-notes', paths: ['c/p/3.png', 'c/p/1.png'] }]);
 assert.deepEqual(drops, []);
});
