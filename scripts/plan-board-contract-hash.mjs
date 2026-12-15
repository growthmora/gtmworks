import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The hash of the Plan board's contract (#3429): addons/plan-board/contract.mjs is what the gate and the Add-on read their
// headers and paths from, so the two hold together only while they were built from the same file. Its sha256 is written
// into contract-hash.mjs beside it, which both import: the Add-on says it at contract.mjs contractPath, and the gate
// passes nothing on to an Add-on that says another (lib/plan-board-gate.mjs). A change to contract.mjs writes it again:
//   node scripts/plan-board-contract-hash.mjs write
// and tests/plan-board-contract-hash.test.mjs fails while it is not written.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
export const contractFile='addons/plan-board/contract.mjs';
export const hashFile='addons/plan-board/contract-hash.mjs';
/** The hash file's text for the contract as it is now. */
export function contractHashText() {
 const hash=createHash('sha256').update(readFileSync(join(root,contractFile))).digest('hex');
 return `// Written by scripts/plan-board-contract-hash.mjs from contract.mjs (#3429): do not edit by hand.\n/** The sha256 of contract.mjs, which the Add-on was built with and the gate checks it against. */\nexport const contractHash='${hash}';\n`;
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href) {
 if(process.argv[2]!=='write') { console.error('Usage: node scripts/plan-board-contract-hash.mjs write'); process.exit(1); }
 writeFileSync(join(root,hashFile),contractHashText());
 console.log(`Wrote ${hashFile}`);
}
