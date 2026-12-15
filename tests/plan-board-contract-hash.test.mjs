import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contractHashText, hashFile } from '../scripts/plan-board-contract-hash.mjs';

// #3429: the gate and the Add-on each read the contract's hash from contract-hash.mjs, so it must be the hash of
// contract.mjs as committed; otherwise both would agree on a contract neither has.
test('contract-hash.mjs holds the hash of contract.mjs as it is',()=>{
 assert.equal(readFileSync(hashFile,'utf8'),contractHashText(),'run node scripts/plan-board-contract-hash.mjs write');
});
