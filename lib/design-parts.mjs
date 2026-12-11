import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

// The design system is kept in parts (ADR 0053, #2524): DESIGN.md keeps the shared system, and a screen or Add-on that
// has rules and tokens of its own keeps them in a part of its own, so a ticket on one screen never edits the lines of
// another's. Each part is a markdown file with a front matter of the same sections as DESIGN.md's (colors, typography,
// rounded, spacing, shadows, motion, components). Add a new screen's part to this list and to DESIGN.md's "Parts"; a part
// keeps only names that start with one of its `prefixes` (tests/design-values.test.mjs), the shared file none of them.
export const designParts=[
 { name:'shared', file:'DESIGN.md', prefixes:/** @type {string[]} */([]) },
 // The Plan board is a part per area, so tickets on different Plan board screens never edit one file either (a file of
 // the Add-on is held to 600 lines, tests/plan-board-shape.test.mjs). The first holds the board, its lists and cards, the
 // bars, popovers and menus, and the rules; a name goes in the part whose prefixes it starts with, else in this one.
 { name:'plan-board', file:'addons/plan-board/DESIGN.md', prefixes:['pb-','plan-board-'] },
 { name:'plan-board-card', file:'addons/plan-board/design/card.md', prefixes:['pb-card-','pb-qe-','plan-board-card-'] },
 { name:'plan-board-home', file:'addons/plan-board/design/home.md', prefixes:['pb-page-','pb-border-selected','pb-tile-','pb-home-','pb-settings-','pb-shortcut','pb-background-neutral','pb-icon-success','pb-surface-hovered','pb-table-','pb-calendar-','pb-dialog-title','plan-board-home-','plan-board-workspace-','plan-board-settings-','plan-board-shortcuts-','plan-board-automation-','plan-board-power-up-'] },
 { name:'plan-board-views', file:'addons/plan-board/design/views.md', prefixes:['pb-view-','pb-done-icon','pb-inbox-','pb-planner-','pb-switch-','pb-acc-','pb-label','pb-badge','plan-board-label','plan-board-badge','plan-board-view-'] },
];
/** The sections a part's front matter holds, each a map of names to values. */
export const designSections=['colors','typography','rounded','spacing','shadows','motion','components'];

/** The front matter of a design file's text, parsed. @param {string} text @param {string} file */
function frontMatterOf(text,file) {
 const matter=text.match(/^---\n([\s\S]*?)\n---\n/);
 if(!matter) throw new Error(`${file} has no front matter`);
 return /** @type {Record<string,Record<string,unknown>>} */(load(matter[1]));
}
/** One part's front matter, read from the repo at root. @param {string} root @param {string} name */
export function readPart(root,name) {
 const part=designParts.find(found=>found.name===name);
 if(!part) throw new Error(`no design part ${name}`);
 return frontMatterOf(readFileSync(join(root,part.file),'utf8'),part.file);
}
/**
 * Every part's front matter as one design: each section holds the names of all the parts. A name two parts both
 * keep is an error, because a value must have one home.
 * @param {string} root
 * @returns {Record<string,Record<string,any>> & import('./design-css.mjs').DesignTokens}
 */
export function readDesign(root) {
 /** @type {Record<string,Record<string,any>>} */
 const design={};
 /** @type {Record<string,string>} */
 const homes={};
 for(const part of designParts) {
  const matter=frontMatterOf(readFileSync(join(root,part.file),'utf8'),part.file);
  for(const [section,entries] of Object.entries(matter)) {
   if(entries===null||typeof entries!=='object') { design[section]=/** @type {never} */(entries); continue; }
   design[section]??={};
   for(const [name,value] of Object.entries(entries)) {
    if(`${section}.${name}` in homes) throw new Error(`${section}.${name} is in ${homes[`${section}.${name}`]} and in ${part.file}: a value has one home`);
    homes[`${section}.${name}`]=part.file;
    design[section][name]=value;
   }
  }
 }
 return /** @type {never} */(design);
}
