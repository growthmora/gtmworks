import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { colour, fontSize, fontWeight, radius, shadow, space } from '../lib/design-css.mjs';

// The Plan board Add-on's design values (#1366, ADR 0045): its image holds only its own folder, so gtmworks's values are
// written into its stylesheet here, each read from DESIGN.md by its token's name (lib/design-css.mjs), and no value is
// the Add-on's own (#808). tests/plan-board-addon.test.mjs fails while the file is not what this writes.
//   node scripts/plan-board-tokens.mjs write
export const tokensFile='addons/plan-board/public/tokens.css';
/** The stylesheet, from DESIGN.md. */
export function planBoardTokens() {
 /** @type {[string,string][]} */
 const values=[
  ['pane',colour('gw-bg-pane')],['surface',colour('surface')],['hover',colour('gw-bg-hover')],['hairline',colour('hairline')],
  ['text-1',colour('gw-text-1')],['text-2',colour('gw-text-2')],['focus-ring',colour('focus-ring')],['danger',colour('gw-danger-text')],
  ['fs-sm',fontSize('gw-fs-sm')],['fs-msg',fontSize('gw-fs-msg')],['fs-xl',fontSize('gw-fs-xl')],
  ['fw-regular',fontWeight('gw-fw-regular')],['fw-medium',fontWeight('gw-fw-medium')],['fw-semibold',fontWeight('gw-fw-semibold')],
  ['space-sm',space('sm')],['space-md',space('md')],['space-lg',space('lg')],['list-width',space('board-column')],
  ['radius-sm',radius('sm')],['radius-md',radius('md')],['radius-lg',radius('lg')],['radius-full',radius('full')],
  ['shadow',shadow('gw-shadow-popover')],
 ];
 return `/* Written by scripts/plan-board-tokens.mjs from DESIGN.md: do not edit by hand. */\n:root {\n${values.map(([name,value])=>`  --pb-${name}: ${value};`).join('\n')}\n}\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 if(process.argv[2]==='write') writeFileSync(tokensFile,planBoardTokens());
 else if(process.argv[2]==='check') { if(readFileSync(tokensFile,'utf8')!==planBoardTokens()) { console.error(`${tokensFile} is out of date: node scripts/plan-board-tokens.mjs write`); process.exitCode=1; } }
 else { console.error('usage: plan-board-tokens.mjs write | check'); process.exitCode=2; }
}
