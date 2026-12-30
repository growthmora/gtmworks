import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readPart } from '../lib/design-parts.mjs';

// The whiteboard's own design values (#5050, ADR 0054): design/whiteboard.md keeps them, and this writes them into the
// stylesheet the board's page loads, so no colour or size of the map is named anywhere else.
//   node scripts/whiteboard-tokens.mjs write
export const tokensFile = 'design/whiteboard.css';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The stylesheet, from the part. */
export function whiteboardTokens() {
 const { colors, spacing } = readPart(root, 'whiteboard');
 const lines = Object.entries({ ...colors, ...spacing }).map(([name, value]) => `  --${name}: ${value};`);
 return `/* Written by scripts/whiteboard-tokens.mjs from design/whiteboard.md: do not edit by hand. */\n.gw .wb {\n${lines.join('\n')}\n}\n`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 if (process.argv[2] === 'write') writeFileSync(join(root, tokensFile), whiteboardTokens());
 else if (readFileSync(join(root, tokensFile), 'utf8') !== whiteboardTokens()) { console.error(`${tokensFile} is behind design/whiteboard.md: run node scripts/whiteboard-tokens.mjs write`); process.exitCode = 1; }
}
