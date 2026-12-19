import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { designValues } from '../lib/design-css.mjs';
import { readDesign } from '../lib/design-parts.mjs';

// The Plan board Add-on's design values (#1366, ADR 0045): its image holds only its own folder, so gtmworks's values are
// written into its stylesheet here, each read by its token's name (lib/design-css.mjs) from the shared DESIGN.md and from
// the Add-on's own parts, addons/plan-board/DESIGN.md and design/ (ADR 0054), and no value is the Add-on's own (#808). The Trello look
// is the part's `pb-` set: #2351's board from
// design-reference-plan-board/MEASURE.md section 01-board, and #2359's Switch boards popover from
// design-reference-plan-board/c/inbox-planner.html and shared/views.css.
//   node scripts/plan-board-tokens.mjs write
export const tokensFile='addons/plan-board/public/tokens.css';
export const labelsFile='addons/plan-board/label-colours.mjs';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const design=readDesign(root);
const { colour, fontFamily, fontSize, fontWeight, lineHeight, motion, radius, shadow, space }=designValues(design);
/** The hues and shades a label takes, in the picker's order. */
const labelHues=['green','yellow','orange','red','purple','blue','sky','lime','pink','black'];
const shades=['subtle','plain','bold'];
/** The label colours, from the part's Trello accents (#2351): each hue's subtle, plain and bold fill and its ink. */
export function planBoardLabels() {
 /** @type {Record<string,Record<string,string>>} */
 const values={};
 for(const hue of labelHues) values[hue]=Object.fromEntries(shades.map((shade,index)=>[shade,colour(`pb-acc-${hue}-${index+1}`)]));
 /** @type {Record<string,string>} */
 const inks={ ...Object.fromEntries(labelHues.map(hue=>[hue,colour(`pb-acc-${hue}-t`)])), bold:colour('pb-acc-on-bold') };
 return `// Written by scripts/plan-board-tokens.mjs from DESIGN.md and the Plan board's parts (addons/plan-board/DESIGN.md, design/): do not edit by hand.\nexport const labelValues=${JSON.stringify(values,null,1)};\nexport const labelInks=${JSON.stringify(inks,null,1)};\n`;
}
/** The stylesheet, from DESIGN.md. */
export function planBoardTokens() {
 /** @type {[string,string][]} */
 const values=[
  ['pane',colour('gw-bg-pane')],['surface',colour('surface')],['hover',colour('gw-bg-hover')],['hairline',colour('hairline')],
  ['text-1',colour('gw-text-1')],['text-2',colour('gw-text-2')],['text-3',colour('gw-text-3')],['focus-ring',colour('focus-ring')],
  // The screens that keep gtmworks's own look (Home, the card dialog, the menus) take their old values; the board's Trello
  // look has its own tokens below (#2351).
  ['column',colour('gw-bg-sidebar')],['active',colour('gw-bg-active')],['border-1',colour('gw-border-1')],['border-2',colour('gw-border-2')],
  ['primary',colour('gw-primary')],['primary-hover',colour('gw-primary-hover')],['on-primary',colour('gw-on-primary')],
  ['btn2',colour('gw-btn2-bg')],['btn2-hover',colour('gw-btn2-hover')],['focus',colour('gw-focus')],['danger',colour('gw-danger-text')],
  // The shell's look (#3701, design-reference-layout): its surfaces, lines, rows, frame and motion, so the board sits in
  // the one frame every page has and moves as every page does (120/180/260ms, transform and opacity only).
  ['bg-chrome',colour('gw-bg-chrome')],['bg-list',colour('gw-bg-list')],['bg-card',colour('gw-bg-card')],['bg-raise',colour('gw-bg-raise')],
  ['bg-input',colour('gw-bg-input')],['bg-sunken',colour('gw-bg-sunken')],['line-1',colour('gw-line-1')],['line-2',colour('gw-line-2')],
  ['wait',colour('gw-wait')],['on-wait',colour('gw-on-wait')],['ok',colour('gw-ok')],
  ['fs-2xs',fontSize('gw-fs-2xs')],['fs-lg',fontSize('gw-fs-lg')],
  ['row',space('gw-row')],['row-lg',space('gw-row-lg')],['row-touch',space('gw-row-touch')],['head-h',space('gw-head-h')],['top-h',space('gw-top-h')],
  ['rail-w',space('gw-rail-w')],['panel-w',space('gw-panel-w')],['peek-w',space('gw-peek-w')],
  ['dur-fast',motion('gw-dur-fast')],['dur',motion('gw-dur')],['dur-slow',motion('gw-dur-slow')],
  ['dur-fast-out',motion('gw-dur-fast-out')],['dur-out',motion('gw-dur-out')],['dur-slow-out',motion('gw-dur-slow-out')],
  ['ease-out',motion('gw-ease-out')],['ease-in',motion('gw-ease-in')],
  ['fs-xs',fontSize('gw-fs-xs')],['fs-sm',fontSize('gw-fs-sm')],['fs-base',fontSize('gw-fs-base')],['fs-msg',fontSize('gw-fs-msg')],['fs-xl',fontSize('gw-fs-xl')],
  ['fw-regular',fontWeight('gw-fw-regular')],['fw-medium',fontWeight('gw-fw-medium')],['fw-semibold',fontWeight('gw-fw-semibold')],
  ['space-xs',space('xs')],['space-sm',space('sm')],['space-md',space('md')],['space-lg',space('lg')],['list-width',space('board-column')],
  ['radius-sm',radius('sm')],['radius-md',radius('md')],['radius-lg',radius('lg')],['radius-full',radius('full')],
  // A list's colour (#1380) is chosen by people, as a label's is: each from Trello's accents (#2351).
  ['colour-green',colour('pb-acc-green-2')],['colour-amber',colour('pb-acc-yellow-2')],['colour-red',colour('pb-acc-red-2')],
  ['colour-violet',colour('pb-acc-purple-2')],['colour-blue',colour('pb-acc-blue-2')],['colour-sky',colour('pb-acc-sky-2')],
  ['colour-teal',colour('pb-acc-sky-3')],['colour-rose',colour('pb-acc-pink-2')],['colour-indigo',colour('pb-acc-blue-3')],['colour-slate',colour('pb-acc-black-2')],
  // An Agent's face (#1384), in its own colour as gtmworks draws it (#2351 changes the board's look, not the Agents').
  ...['indigo','violet','sky','teal','jade','rose','dusk','slate'].map(hue=>/** @type {[string,string]} */([`agent-${hue}`,colour(`agent-${hue}`)])),
  // The shadows, dark as every value is (ADR 0070).
  ['shadow',shadow('gw-shadow-popover')],['shadow-card',shadow('gw-shadow-card')],['shadow-modal',shadow('gw-shadow-modal')],
  ['shadow-overlay',shadow('pb-shadow-overlay')],['shadow-raised',shadow('pb-shadow-raised')],
  // The Plan board's Trello look (#2351): the semantic values, sizes, radii, type and shadows of the board's screens.
  // Its frame takes the shell's surfaces (#3701, FEATURES §4 Host frame): the top bar is the shell's chrome, and the page
  // and a board with no background of its own are the shell's pane, so the Plan tab sits in the Work page with no seam.
  ['board-bg',colour('gw-bg-pane')],['topbar-bg',colour('gw-bg-chrome')],['topbar-fg',colour('pb-topbar-fg')],
  ['topbar-hover',colour('pb-topbar-hover')],['topbar-pressed',colour('pb-topbar-pressed')],
  ['search-bg',colour('pb-search-bg')],['search-border',colour('pb-search-border')],['search-fg',colour('pb-search-fg')],
  ['create-bg',colour('pb-create-bg')],['create-hover',colour('pb-create-hover')],['create-fg',colour('pb-create-fg')],
  ['logo-fg',colour('pb-logo-fg')],['notif-bg',colour('pb-notif-bg')],['notif-fg',colour('pb-notif-fg')],
  ['boardbar-bg',colour('pb-boardbar-bg')],['boardbar-fg',colour('pb-boardbar-fg')],['boardbar-hover',colour('pb-boardbar-hover')],
  ['boardbar-active-bg',colour('pb-boardbar-active-bg')],['boardbar-active-fg',colour('pb-boardbar-active-fg')],
  ['share-bg',colour('pb-share-bg')],['share-hover',colour('pb-share-hover')],['share-fg',colour('pb-share-fg')],['star-on',colour('pb-star-on')],
  // The boards home and the workspace pages (#2360), from the same set.
  ['page-bg',colour('gw-bg-pane')],['page-text',colour('pb-page-text')],['page-text-subtle',colour('pb-page-text-subtle')],
  ['page-text-subtlest',colour('pb-page-text-subtlest')],['page-icon-subtle',colour('pb-page-icon-subtle')],['page-link',colour('pb-page-link')],
  ['page-hover',colour('pb-page-hover')],['page-sunken',colour('pb-page-sunken')],['input-hover',colour('pb-input-hover')],
  ['border-selected',colour('pb-border-selected')],
  ['tile-create-bg',colour('pb-hover')],['tile-star-fg',colour('pb-tile-star-fg')],['tile-star-hover',colour('pb-tile-star-hover')],['tile-tag-bg',colour('pb-tile-tag-bg')],['tile-tag-fg',colour('pb-tile-tag-fg')],
  ['tile-fg',colour('pb-tile-fg')],['tile-fg-soft',colour('pb-tile-fg-soft')],['tile-shade-top',colour('pb-tile-shade-top')],['tile-shade-foot',colour('pb-tile-shade-foot')],['tile-text-shadow',colour('pb-tile-text-shadow')],
  ['list-bg',colour('pb-list-bg')],['list-fg',colour('pb-list-fg')],['list-fg-subtle',colour('pb-list-fg-subtle')],['text-subtlest',colour('pb-text-subtlest')],
  ['addlist-bg',colour('pb-addlist-bg')],['addlist-hover',colour('pb-addlist-hover')],['addlist-fg',colour('pb-addlist-fg')],
  ['card-bg',colour('pb-card-bg')],['card-fg',colour('pb-card-fg')],['card-hover-ring',colour('pb-card-hover-ring')],['placeholder-bg',colour('pb-placeholder-bg')],
  // The popovers and the Share dialog (#2353).
  ['pop-bg',colour('pb-pop-bg')],['pop-title',colour('pb-pop-title')],['link',colour('pb-link')],['blanket',colour('pb-blanket')],['sunken-bg',colour('pb-sunken-bg')],
  ['pressed',colour('pb-pressed')],['btn-fg',colour('pb-btn-fg')],['selected-bg',colour('pb-selected-bg')],['selected-fg',colour('pb-selected-fg')],
  ['btn-bg',colour('pb-btn-bg')],['btn-hover',colour('pb-btn-hover')],
  ['primary-bg',colour('pb-primary-bg')],['primary-bg-hover',colour('pb-primary-hover')],['primary-fg',colour('pb-primary-fg')],
  ['danger-bg',colour('pb-danger-bg')],['danger-hover',colour('pb-danger-hover')],['danger-fg',colour('pb-danger-fg')],
  // Trello's `pb-focus` is its blue; gtmworks's teal is already `--pb-focus`, so the board menu's fields take it apart.
  ['field-focus',colour('pb-focus')],
  ['input-bg',colour('pb-input-bg')],['input-border',colour('pb-input-border')],['divider',colour('pb-divider')],
  ['surface-overlay',colour('pb-surface-overlay')],['surface-sunken',colour('pb-surface-sunken')],['text-danger',colour('pb-text-danger')],
  ['due-soon-bg',colour('pb-due-soon-bg')],['due-soon-fg',colour('pb-due-soon-fg')],['due-over-bg',colour('pb-due-over-bg')],['due-over-fg',colour('pb-due-over-fg')],
  ['due-done-bg',colour('pb-due-done-bg')],['due-done-fg',colour('pb-due-done-fg')],['check-done-bg',colour('pb-check-done-bg')],['check-done-fg',colour('pb-check-done-fg')],
  ['nav-bg',colour('pb-nav-bg')],['nav-active-bg',colour('pb-nav-active-bg')],['nav-active-fg',colour('pb-nav-active-fg')],
  // The account pages and the shortcuts dialog (#2362): Trello's home top bar, settings frame and dialog surface.
  ['home-topbar-bg',colour('pb-home-topbar-bg')],['home-topbar-fg',colour('pb-home-topbar-fg')],
  ['settings-side-bg',colour('pb-settings-side-bg')],['settings-main-bg',colour('pb-settings-main-bg')],
  ['surface-overlay',colour('pb-surface-overlay')],['surface-hovered',colour('pb-surface-hovered')],['background-neutral',colour('pb-background-neutral')],
  ['background-neutral-hovered',colour('pb-background-neutral-hovered')],['icon-success',colour('pb-icon-success')],
  // The quick card editor's scrim and side buttons (#2352).
  ['qe-overlay',colour('pb-qe-overlay')],['qe-btn-bg',colour('pb-qe-btn-bg')],['qe-btn-hover',colour('pb-qe-btn-hover')],['qe-btn-fg',colour('pb-qe-btn-fg')],
  ['scroll-thumb',colour('pb-scroll-thumb')],['scroll-track',colour('pb-scroll-track')],['list-scroll-thumb',colour('pb-list-scroll-thumb')],
  // The open card (#2355): its pane, chip, tools, banner, mentions and fills, and the blanket over the dimmed board.
  ['card-pane',colour('pb-card-pane')],['card-divider',colour('pb-card-divider')],
  ['card-chip-bg',colour('pb-card-chip-bg')],['card-chip-hover',colour('pb-card-chip-hover')],
  ['card-tool-bg',colour('pb-card-tool-bg')],['card-tool-hover',colour('pb-card-tool-hover')],['card-tool-fg',colour('pb-card-tool-fg')],
  ['card-cover-navy',colour('pb-card-cover-navy')],['card-on-cover',colour('pb-card-on-cover')],['card-btn-ring',colour('pb-card-btn-ring')],
  ['card-progress',colour('pb-card-progress')],['card-progress-done',colour('pb-card-progress-done')],
  ['card-warn-bg',colour('pb-card-warn-bg')],['card-warn-fg',colour('pb-card-warn-fg')],['card-warn-stripe',colour('pb-card-warn-stripe')],
  ['card-mention-bg',colour('pb-card-mention-bg')],['card-mention-fg',colour('pb-card-mention-fg')],
  ['card-highlight',colour('pb-card-highlight')],['card-item-hover',colour('pb-card-item-hover')],['card-blanket',colour('pb-card-blanket')],
  // The brand blue the top bar's Create and a primary button take (#2359).
  ['brand-bg',colour('pb-primary-bg')],['brand-hover',colour('pb-primary-hover')],['brand-fg',colour('pb-primary-fg')],
  ['font',fontFamily('pb-font')],['fs-12',fontSize('pb-label')],['fs-14',fontSize('pb-body')],['fs-16',fontSize('pb-board-name')],['fs-17',fontSize('pb-logo')],['fs-24',fontSize('pb-settings-title')],['fs-20',fontSize('pb-dialog-title')],
  ['fw-400',fontWeight('pb-body')],['fw-500',fontWeight('pb-button')],['fw-600',fontWeight('pb-list-name')],['fw-653',fontWeight('pb-board-name')],
  ['lh-16',lineHeight('pb-label')],['lh-20',lineHeight('pb-body')],['lh-24',lineHeight('pb-logo')],['lh-32',lineHeight('pb-board-name')],
  ['r-3',radius('pb-r-3')],['r-4',radius('pb-r-4')],['r-6',radius('pb-r-6')],['r-8',radius('pb-r-8')],['r-12',radius('pb-r-12')],['r-full',radius('pb-r-full')],
  ['topbar-h',space('pb-topbar-h')],['boardbar-h',space('pb-boardbar-h')],['list-w',space('pb-list-w')],['card-w',space('pb-card-w')],['panel-h',space('pb-panel-h')],
  ['card-dialog-w',space('pb-card-dialog-w')],['card-main-w',space('pb-card-main-w')],
  ['card-cover-h',space('pb-card-cover-h')],['card-cover-narrow-h',space('pb-card-cover-narrow-h')],
  ['card-top',space('pb-card-top')],['card-bottom',space('pb-card-bottom')],
  // The card's side peek and Open full (#3703).
  ['card-side-w',space('pb-card-side-w')],['card-full-max',space('pb-card-full-max')],['card-shadow-peek',shadow('pb-card-shadow-peek')],
  ['card-peek-head-h',space('pb-card-peek-head-h')],['card-data-label-w',space('pb-card-data-label-w')],['card-fold-h',space('pb-card-fold-h')],
  ['card-emoji-grid-w',space('pb-card-emoji-grid-w')],['card-emoji-cell',space('pb-card-emoji-cell')],['card-emoji-grid-h',space('pb-card-emoji-grid-h')],
  ['card-peek-bg',colour('pb-card-peek-bg')],['card-peek-r',radius('pb-card-peek-r')],
  ['card-peek-fs',fontSize('pb-card-peek-body')],['card-peek-lh',lineHeight('pb-card-peek-body')],
  ['card-peek-title-fs',fontSize('pb-card-peek-title')],['card-peek-title-lh',lineHeight('pb-card-peek-title')],
  ['card-menu-w',space('pb-card-menu-w')],['card-menu-top',space('pb-card-menu-top')],['card-menu-row-h',space('pb-card-menu-row-h')],['card-menu-sep-h',space('pb-card-menu-sep-h')],
  // A card front in the layout's look (#3702): its 13 px title and its lift.
  ['front-title-fs',fontSize('pb-front-title')],['front-title-lh',lineHeight('pb-front-title')],['shadow-front',shadow('pb-shadow-front')],
  ['card-title-fs',fontSize('pb-card-title')],['card-title-lh',lineHeight('pb-card-title')],
  ['card-title-narrow-fs',fontSize('pb-card-title-narrow')],['card-title-narrow-lh',lineHeight('pb-card-title-narrow')],
  ['settings-side-w',space('pb-settings-side-w')],['settings-content-w',space('pb-settings-content-w')],['settings-control-h',space('pb-settings-control-h')],['settings-keyword-w',space('pb-settings-keyword-w')],['settings-select-w',space('pb-settings-select-w')],['shortcuts-w',space('pb-shortcuts-w')],
  ['switch-w',space('pb-switch-w')],['view-add-menu-w',space('pb-view-add-menu-w')],
  ['switch-row-h',space('pb-switch-row-h')],['switch-input-h',space('pb-switch-input-h')],['switch-thumb-w',space('pb-switch-thumb-w')],
  ['switch-thumb-h',space('pb-switch-thumb-h')],['switch-ws-tile',space('pb-switch-ws-tile')],
  ['feed-aside-w',space('pb-home-feed-aside-w')],['feed-gap',space('pb-home-feed-gap')],['home-ws-w',space('pb-home-ws-w')],['home-row-h',space('pb-home-row-h')],
  ['due-pill-h',space('pb-home-due-pill-h')],['chip-h',space('pb-home-chip-h')],['create-photos-h',space('pb-home-create-photos-h')],['mention-mark',space('pb-home-mention-mark')],
  ['pop-w',space('pb-pop-w')],['info-w',space('pb-info-w')],['filter-w',space('pb-filter-w')],['notif-w',space('pb-notif-w')],['share-w',space('pb-share-w')],['pop-h',space('pb-pop-h')],
  ['pop-btn',space('pb-pop-btn')],['pop-gap',space('pb-pop-gap')],['pop-pad',space('pb-pop-pad')],['pop-dates-w',space('pb-pop-dates-w')],
  ['pop-cal-h',space('pb-pop-cal-h')],['pop-field-w',space('pb-pop-field-w')],['pop-field-h',space('pb-pop-field-h')],['pop-row-h',space('pb-pop-row-h')],
  ['pop-cell-w',space('pb-pop-cell-w')],['pop-tile-w',space('pb-pop-tile-w')],['pop-tile-h',space('pb-pop-tile-h')],
  // The ten label hues of Trello's palette, subtle, plain, bold and their ink (labels.mjs draws with these).
  ...['green','yellow','orange','red','purple','blue','sky','lime','pink','black'].flatMap(hue=>
   /** @type {[string,string][]} */([1,2,3,'t'].map(shade=>[`acc-${hue}-${shade}`,colour(`pb-acc-${hue}-${shade}`)]))),
  ['acc-on-bold',colour('pb-acc-on-bold')],
  // The view switcher and the five views (#2358): Trello's panel, off-day and chart colours.
  ['view-panel',colour('pb-view-panel')],['view-off',colour('pb-view-off')],['view-soon',colour('pb-view-soon')],['view-later',colour('pb-view-later')],['done-icon',colour('pb-done-icon')],
 ];
 return `/* Written by scripts/plan-board-tokens.mjs from DESIGN.md and the Plan board's parts (addons/plan-board/DESIGN.md, design/): do not edit by hand. */\n:root {\n${values.map(([name,value])=>`  --pb-${name}: ${value};`).join('\n')}\n}\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 if(process.argv[2]==='write') { writeFileSync(tokensFile,planBoardTokens()); writeFileSync(labelsFile,planBoardLabels()); }
 else if(process.argv[2]==='check') {
  if(readFileSync(tokensFile,'utf8')!==planBoardTokens()) { console.error(`${tokensFile} is out of date: node scripts/plan-board-tokens.mjs write`); process.exitCode=1; }
  if(readFileSync(labelsFile,'utf8')!==planBoardLabels()) { console.error(`${labelsFile} is out of date: node scripts/plan-board-tokens.mjs write`); process.exitCode=1; }
 }
 else { console.error('usage: plan-board-tokens.mjs write | check'); process.exitCode=2; }
}
