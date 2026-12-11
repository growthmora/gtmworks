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
  ['text-1',colour('gw-text-1')],['text-2',colour('gw-text-2')],['text-3',colour('gw-text-3')],['focus-ring',colour('focus-ring')],
  // The board's lists, its Plan cards and its buttons (#1368), as gtmworks's own board draws its columns and Cards.
  ['column',colour('gw-bg-sidebar')],['active',colour('gw-bg-active')],['border-1',colour('gw-border-1')],['border-2',colour('gw-border-2')],
  ['primary',colour('gw-primary')],['primary-hover',colour('gw-primary-hover')],['on-primary',colour('gw-on-primary')],
  ['btn2',colour('gw-btn2-bg')],['btn2-hover',colour('gw-btn2-hover')],['focus',colour('gw-focus')],['danger',colour('gw-danger-text')],
  ['fs-xs',fontSize('gw-fs-xs')],['fs-sm',fontSize('gw-fs-sm')],['fs-base',fontSize('gw-fs-base')],['fs-msg',fontSize('gw-fs-msg')],['fs-xl',fontSize('gw-fs-xl')],
  ['fw-regular',fontWeight('gw-fw-regular')],['fw-medium',fontWeight('gw-fw-medium')],['fw-semibold',fontWeight('gw-fw-semibold')],
  ['space-xs',space('xs')],['space-sm',space('sm')],['space-md',space('md')],['space-lg',space('lg')],['list-width',space('board-column')],
  ['radius-sm',radius('sm')],['radius-md',radius('md')],['radius-lg',radius('lg')],['radius-full',radius('full')],
  // A list's colour (#1380) is chosen by people, as a label's is: each from gtmworks's own hues, the board stages' and the
  // Agents' faces' (DESIGN.md, "The Neutral Canvas Rule"), with the destructive red.
  ['colour-green',colour('stage-green')],['colour-amber',colour('stage-amber')],['colour-red',colour('destructive')],
  ['colour-violet',colour('stage-violet')],['colour-blue',colour('stage-blue')],['colour-sky',colour('agent-sky')],
  ['colour-teal',colour('agent-teal')],['colour-rose',colour('agent-rose')],['colour-indigo',colour('agent-indigo')],['colour-slate',colour('agent-slate')],
  // An Agent's face (#1384), in its own colour as gtmworks draws it.
  ...['indigo','violet','sky','teal','jade','rose','dusk','slate'].map(hue=>/** @type {[string,string]} */([`agent-${hue}`,colour(`agent-${hue}`)])),
  ['shadow',shadow('gw-shadow-popover')],['shadow-card',shadow('gw-shadow-card')],['shadow-modal',shadow('gw-shadow-modal')],
 ];
 return `/* Written by scripts/plan-board-tokens.mjs from DESIGN.md: do not edit by hand. */\n:root {\n${values.map(([name,value])=>`  --pb-${name}: ${value};`).join('\n')}\n}\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 if(process.argv[2]==='write') writeFileSync(tokensFile,planBoardTokens());
 else if(process.argv[2]==='check') { if(readFileSync(tokensFile,'utf8')!==planBoardTokens()) { console.error(`${tokensFile} is out of date: node scripts/plan-board-tokens.mjs write`); process.exitCode=1; } }
 else { console.error('usage: plan-board-tokens.mjs write | check'); process.exitCode=2; }
}
