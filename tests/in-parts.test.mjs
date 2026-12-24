import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inParts } from '../lib/in-parts.mjs';

test('an act on many is asked a part at a time to its end, or to the first part not taken', async () => {
 const asked = []; const ask = async part => { asked.push(part.join('')); return asked.length < 3; };
 assert.deepEqual(await inParts(['a', 'b', 'c'], 2, ask, went => went), { taken: [true, true], refused: null, unanswered: [] });
 asked.length = 0;
 assert.deepEqual(await inParts([...'abcdefgh'], 2, ask, went => went), { taken: [true, true], refused: false, unanswered: ['e', 'f', 'g', 'h'] }, 'its part and every one after it');
 assert.deepEqual(asked, ['ab', 'cd', 'ef']);
 assert.deepEqual(await inParts([], 2, ask, went => went), { taken: [], refused: null, unanswered: [] });
});
