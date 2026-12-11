import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reactions } from './comments.mjs';
import { guest, hasDrawer, visitor } from './contract.mjs';
import { colours } from './labels.mjs';
import { assetsPath } from './assets.mjs';
import { cataloguesOf } from './messages.mjs';
import { ownStickers } from './stickers.mjs';
import { noteFilters } from './store/notifications.mjs';
import { shortcuts as shortcutRows } from './shortcuts.mjs';

// The Add-on's pages (#1366, #1370, #1371, #1381, #1701): the frame every page is drawn in, in the person's language and
// light or dark, and the Company's boards, one board, a private board, an invite link and the Company's Guests.
const here=dirname(fileURLToPath(import.meta.url));
/** The Add-on's version, from its package. */
export const version=JSON.parse(readFileSync(join(here,'package.json'),'utf8')).version;
/** The Add-on's words in each language: every area's catalogue of messages/, read once (messages.mjs, #1821). */
export const catalogues=cataloguesOf(join(here,'messages'));

/** @param {'en'|'ar'} language */
export const wordsOf=language=>(/** @type {string} */ name,/** @type {string[]} */ ...values)=>{
 const said=catalogues[language][name];
 if(said===undefined) throw new Error(`Missing message: ${name}`);
 return said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
};
/**
 * The page's stylesheets, every one of public/ (#1821): gtmworks's values and the Add-on's own look first, then each
 * area's own in name order, so a new area's look is a file of its own and no line here. The split screen's own (#1394) is
 * linked only on a page drawn in it, and the bell's (#1377) only on a person's page, beside its script.
 */
// The board's own look, one part per area under public/styles/ (#2402), in the order app.css held them, so its cascade is
// unchanged.
const styleParts=['base','board','card','share','attachments','guests','board-menu','aging','checklists','card-actions','comments','templates'];
const stylesheets=['tokens.css',...styleParts.map(area=>`styles/${area}.css`),...readdirSync(join(here,'public')).filter(name=>/^[a-z-]+\.css$/.test(name)&&!['tokens.css','bell.css'].includes(name)).sort()];
const escape=(/** @type {string} */ text)=>text.replace(/[&<>"']/g,mark=>`&#${mark.charCodeAt(0)};`);

const roleWords=/** @type {const} */({admin:'roleAdmin',member:'roleMember',observer:'roleObserver'});
// A Company Viewer reads the boards and makes none (spec #1365: a Viewer is at most an Observer); a visitor only reads a
// public board. A Guest (#1371) changes the boards they are on as their role there lets them, and makes none.
export const writes=(/** @type {string} */ role)=>role!=='viewer'&&role!==visitor;
export const makesBoards=(/** @type {string} */ role)=>writes(role)&&role!==guest;

/** The words of the bell's filter, by its choice (store/notifications.mjs noteFilters). */
const filterWords=/** @type {const} */({mentions:'noteFilterMentions',comments:'noteFilterComments',assigned:'noteFilterAssigned',dates:'noteFilterDates',cards:'noteFilterCards',boards:'noteFilterBoards'});
/**
 * The search box at the top of every page of a person's (#1390): it offers the first cards and boards found as the person
 * types, and Enter opens the search page with all of them (page/search.js). @param {(name:string,...values:string[])=>string} t
 */
const searchBoxOf=t=>`<form class="search-box" id="search-box" role="search" method="get" action="search"><svg class="search-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m12.4 12.4 3.6 3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg><label class="visually-hidden" for="search-q">${escape(t('search'))}</label>`
 +`<input type="search" id="search-q" name="q" dir="auto" maxlength="500" autocomplete="off" placeholder="${escape(t('searchPlaceholder'))}" aria-controls="search-suggestions" aria-expanded="false">`
 +`<div class="search-suggestions" id="search-suggestions" hidden></div></form>`;
/**
 * The Plan board's bell (#1377), at the top of every page of a person's: the count of their unread notifications, and its
 * panel, which page/bell.js fills. Beside it the app bar Trello draws (#2351): the apps, logo and search at its start, its
 * Create button, and the notifications, information and account at its end. @param {(name:string,...values:string[])=>string} t
 */
const topbarIcons={
 apps:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 3h4v4H3zM8 3h4v4H8zM13 3h4v4h-4zM3 8h4v4H3zM8 8h4v4H8zM13 8h4v4h-4zM3 13h4v4H3zM8 13h4v4H8zM13 13h4v4h-4z" fill="currentColor"/></svg>',
 info:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9v4.5M10 6.2v.1" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
 person:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="10" cy="7" r="3.25" fill="currentColor"/><path d="M3.8 17c.5-3.1 2.9-5 6.2-5s5.7 1.9 6.2 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
 mark:'<svg class="mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><rect x="1" y="1" width="18" height="18" rx="5" fill="currentColor"/><path d="M5 13.5h3.25v-3.5h3.5V6.5H15" fill="none" stroke="var(--pb-topbar-bg)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
/** The boards home's own line icons (#2360), 16 px as the reference draws them; our own drawings, never Trello's. */
const homeIcons={
 board:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><rect x="2.75" y="3.75" width="14.5" height="12.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M7.5 4v12M12.5 4v12" stroke="currentColor" stroke-width="1.5"/></svg>',
 template:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><rect x="2.75" y="3.75" width="14.5" height="12.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2.75 8h14.5M8 8v8.25" stroke="currentColor" stroke-width="1.5"/></svg>',
 card:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><rect x="2.75" y="4.75" width="14.5" height="10.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 8h8M6 11h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
 star:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="m10 3.2 2.05 4.15 4.58.67-3.31 3.23.78 4.56L10 13.66l-4.1 2.15.78-4.56-3.31-3.23 4.58-.67z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
 clock:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 5.8V10l2.8 1.7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
 people:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="8" cy="7" r="2.75" fill="currentColor"/><path d="M2.8 16c.4-2.7 2.4-4.3 5.2-4.3s4.8 1.6 5.2 4.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="14.2" cy="7.6" r="2" fill="currentColor"/></svg>',
 gear:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="2.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 2.8v1.7M10 15.5v1.7M2.8 10h1.7M15.5 10h1.7M4.9 4.9l1.2 1.2M13.9 13.9l1.2 1.2M15.1 4.9l-1.2 1.2M6.1 13.9l-1.2 1.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
 chevron:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="m5.5 8 4.5 4.5L14.5 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 plus:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M10 4v12M4 10h12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
 close:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
};
const bellOf=t=>`<div class="top-bar" role="banner"><div class="tb-start">`
 +`<a class="tb-icon" href="./" aria-label="${escape(t('switchTo'))}" title="${escape(t('switchTo'))}">${topbarIcons.apps}</a>`
 +`<a class="tb-logo" href="./" aria-label="${escape(t('allBoards'))}">${topbarIcons.mark}<span class="tb-word">gtmworks</span></a></div>`
 +`<div class="tb-mid">${searchBoxOf(t)}<button type="button" class="tb-create" id="tb-create" aria-haspopup="dialog" aria-expanded="false" aria-label="${escape(t('createBtn'))}"><span class="tb-create-text">${escape(t('createBtn'))}</span><span class="tb-create-plus" aria-hidden="true">+</span></button></div>`
 +`<div class="tb-end"><div class="bell-place"><button type="button" class="bell" id="bell" aria-haspopup="dialog" aria-expanded="false" aria-controls="bell-panel" aria-label="${escape(t('notifications'))}">`
 +`<svg class="bell-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 3a6 6 0 0 0-6 6v3.6L4.4 15.4A1 1 0 0 0 5.3 17h13.4a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Zm-2.5 15a2.5 2.5 0 0 0 5 0Z" fill="currentColor"/></svg>`
 +`<span class="bell-count" id="bell-count" hidden>0</span></button>`
 +`<section class="bell-panel" id="bell-panel" role="dialog" aria-modal="false" aria-labelledby="bell-title" hidden>`
 +`<header class="bell-head"><h2 id="bell-title">${escape(t('notificationsTitle'))}</h2><button type="button" class="bell-close" id="bell-close" aria-label="${escape(t('close'))}">×</button></header>`
 +`<div class="bell-body"><div class="bell-tools"><label class="bell-toggle"><input type="checkbox" id="bell-unread"> ${escape(t('onlyUnread'))}</label>`
 +`<span class="bell-filter"><label for="bell-filter">${escape(t('noteFilter'))}</label> <select id="bell-filter"><option value="">${escape(t('noteFilterAll'))}</option>`
 +Object.entries(noteFilters).map(([name,kinds])=>`<option value="${name}" data-kinds="${kinds.join(' ')}">${escape(t(filterWords[/** @type {keyof typeof filterWords} */(name)]))}</option>`).join('')
 +`</select></span><button type="button" class="bell-read-all" id="bell-read-all">${escape(t('markAllRead'))}</button></div>`
 +`<div class="bell-desktop"><button type="button" id="bell-desktop" hidden></button><p class="note" id="bell-desktop-said" role="status"></p></div>`
 // The person's email notifications (#1396), once the install sends email (page/email-notifications.js).
 +`<section class="bell-email" id="bell-email" aria-labelledby="bell-email-title" hidden></section>`
 +`<p class="empty" id="bell-empty" hidden></p><ul class="bell-groups" id="bell-groups" hidden></ul>`
 +`<button type="button" class="bell-more" id="bell-more" hidden>${escape(t('moreNotifications'))}</button></div></section></div>`
 +`<button type="button" class="tb-icon" id="tb-info" aria-haspopup="dialog" aria-expanded="false" aria-label="${escape(t('infoMenu'))}" title="${escape(t('infoMenu'))}">${topbarIcons.info}</button>`
 +`<button type="button" class="tb-icon tb-avatar" id="tb-account" aria-haspopup="dialog" aria-expanded="false" aria-label="${escape(t('accountMenu'))}" title="${escape(t('accountMenu'))}">${topbarIcons.person}</button></div></div>`;
/**
 * The account pages' and the shortcuts dialog's icons (#2362), our own 16 px line drawings as the reference draws them:
 * the person, their activity, a card, a gear, the collapse chevron, close and the keyboard.
 */
const accountIcons={
 user:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5.5" r="2.75"/><path d="M3 13.5a5 5 0 0 1 10 0"/></svg>',
 history:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.75 8a5.25 5.25 0 1 0 1.6-3.8"/><path d="M2.5 2.75v2.5H5"/><path d="M8 5.25V8l2 1.25"/></svg>',
 card:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M4.5 6.5h5M4.5 9h3"/></svg>',
 gear:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2"/><path d="M8 1.75v1.6M8 12.65v1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M1.75 8h1.6M12.65 8h1.6M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/></svg>',
 chevLeft:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.75 4.5 6.25 8l3.5 3.5"/></svg>',
 close:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
 keyboard:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1.75" y="4" width="12.5" height="8" rx="1.5"/><path d="M4 6.5h.1M6.5 6.5h.1M9 6.5h.1M11.5 6.5h.1M4.5 9.5h7"/></svg>',
};
/**
 * A page of the Add-on, in the person's language and direction and their light or dark. Its script is native ES modules
 * (#1701): app.js on every page, and before it the page's own (`script`). The Company's
 * boards and a board's page are drawn in the split screen (#1394), with the layout the person left (`split`, their
 * settings): its script, page/split.js, puts the Drawer and the Planner beside the page's own.
 * @param {import('./contract.mjs').GateAt} at @param {string} title @param {string} body
 * @param {boolean} [canChange] @param {''|'start'|'me'|'board-import'|'company-views'} [script] the page's own module under page/, a board's (`start`),
 * a person's own pages' (`me`, #1395) or the import's (#1398) @param {{layout:unknown}|null} [split]
 * @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841), read by the shortcuts list and the board
 */
function page(at,title,body,canChange=writes(at.role),script='',split=null,shortcuts=true) {
 const t=wordsOf(at.language);
 const scheme=at.theme==='device'?'light dark':at.theme;
 // The words the page's script draws the board with, in the person's language.
 const said=JSON.stringify(catalogues[at.language]).replace(/</g,'\\u003c');
 return `<!doctype html><html lang="${at.language}" dir="${at.language==='ar'?'rtl':'ltr'}" style="color-scheme:${scheme}" data-theme="${at.theme}"><head><meta charset="utf-8">`
  +`<meta name="viewport" content="width=device-width, initial-scale=1"><base href="${escape(at.prefix)}/"><title>${escape(title)}</title>`
  +`${stylesheets.filter(name=>split||name!=='split.css').map(name=>`<link rel="stylesheet" href="${assetsPath}/${name}">`).join('')}<script src="${assetsPath}/markdown.js" defer></script>${script?`<script type="module" src="${assetsPath}/page/${script}.js"></script>`:''}`
  +`${split?`<script type="module" src="${assetsPath}/page/split.js"></script>`:''}<script type="module" src="${assetsPath}/app.js"></script>`
  // The bell on every page of a person's (#1377); a visitor, who has no person, has none.
  // The search box beside it (#1390).
  +`${at.role===visitor?'':`<link rel="stylesheet" href="${assetsPath}/bell.css"><script type="module" src="${assetsPath}/page/bell.js"></script><script type="module" src="${assetsPath}/page/search.js"></script><script type="module" src="${assetsPath}/page/menus.js"></script>`}</head>`
  +`<body data-plan-board-version="${escape(version)}" data-role="${escape(at.role)}" data-can-change="${canChange}"${at.role===visitor?'':` data-shortcuts="${shortcuts?'on':'off'}"`}${split?` data-drawer="${hasDrawer(at.role)}"`:''}>${at.role===visitor?'':bellOf(t)}${body}`
  +`<script type="application/json" id="words">${said}</script>`
  +`<script type="application/json" id="colours">${JSON.stringify(colours)}</script>`
  +`<script type="application/json" id="reactions">${JSON.stringify(reactions)}</script>`
  +`<script type="application/json" id="stickers">${JSON.stringify(ownStickers)}</script>`
  +(split?`<script type="application/json" id="layout">${JSON.stringify(split.layout??null).replace(/</g,'\\u003c')}</script>`:'')
  +`<p class="status" id="status" role="status" aria-live="polite"></p>`
  +`<p class="hint" id="shortcuts-hint">${escape(t('shortcutsHint'))}</p>`
  // The keyboard shortcuts dialog (#1391), as design-reference-plan-board draws it (#2362): Trello's rows, the person's
  // "Shortcuts enabled" setting, and a close button. `?` opens it on every page, and Escape or a press outside closes it.
  +`<div class="shortcut-blanket" id="shortcut-blanket" hidden></div>`
  +`<div class="shortcuts" id="shortcuts" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" hidden>`
  +`<div class="sc-head"><h2 id="shortcuts-title">${escape(t('shortcutsTitle'))}</h2>`
  +`${at.role===visitor?'':`<label class="sc-toggle"><span>${escape(t('shortcutsEnabled'))}</span><input type="checkbox" class="sc-toggle-input" id="shortcuts-enabled" data-setting="shortcuts"${shortcuts?' checked':''}></label>`}`
  +`<button type="button" class="sc-close" id="shortcuts-close" aria-label="${escape(t('close'))}">${accountIcons.close}</button></div><div class="sc-body">`
  +shortcutRows.map(row=>`<section class="sc-row"><div class="sc-row-h"><h3>${escape(t(row.title))}</h3><span class="sc-keys" dir="ltr">`
   +row.keys.map(key=>`<kbd class="kbd">${escape(key==='@click'?t('keyClick'):key)}</kbd>`).join('')+`</span></div>`
   +escape(t(row.said)).split('\n').map(line=>`<p>${line}</p>`).join('')+'</section>').join('')
  +`</div></div></body></html>`;
}
/**
 * The Company's boards, the person's starred ones first and marked (#1381), the form that makes one for a Member who may
 * write (from scratch or from a template, #1383), the gallery of the Company's templates the person reads, each made into
 * a board from there, its boards in one collection when one is chosen, its closed boards, each opened to reopen or delete
 * it, and its collections, which a Member who makes boards makes, renames and deletes (#1383). A Guest sees no collection.
 * In the split screen with the person's layout (#1394). It is the person's Home (#1395): above the Company's boards, the
 * boards they viewed lately and those they starred, each a tile that opens it; and the way to My cards and My activity.
 * @param {import('./contract.mjs').GateAt} at @param {import('./db.mjs').Board[]} boards @param {string} said what went wrong, or ''
 * @param {import('./db.mjs').Board[]} [closed]
 * @param {{collections?:Array<{id:string,name:string,boards:string[]}>,collection?:{id:string,name:string}|null,templates?:import('./db.mjs').Board[],layout?:unknown,shortcuts?:boolean,recent?:Array<Pick<import('./db.mjs').Board,'id'|'name'|'starred'|'background'>>}} [more]
 */
export function homePage(at,boards,said='',closed=[],{collections=[],collection=null,templates=[],layout=null,shortcuts=true,recent=[]}={}) {
 const t=wordsOf(at.language);
 const makes=makesBoards(at.role), manages=writes(at.role);
 const workspace=at.companyName||t('workspaceWord');
 const initial=[...workspace][0]??'';
 // The Company's own pages beside the Plan board, opened in gtmworks's place by the frame (#2360): its Members and Settings
 // are gtmworks's, not a second copy drawn here.
 const company=at.prefix.replace(/\/plan\/addon$/,'');
 const membersHref=`${company}/settings?section=members`, settingsHref=`${company}/settings`;
 const icon=(/** @type {keyof typeof homeIcons} */ name)=>homeIcons[name];
 const navLink=(/** @type {string} */ href,/** @type {string} */ word,/** @type {boolean} */ current,/** @type {string} */ iconName,/** @type {boolean} */ external=false)=>
  `<li><a href="${escape(href)}"${current?' aria-current="page"':''}${external?' target="_top"':''}>${icon(/** @type {any} */(iconName))}<span>${escape(t(word))}</span></a></li>`;
 const link=(/** @type {import('./db.mjs').Board} */ board)=>`<li class="btile-cell">${boardTile(t,board)}</li>`;
 // A Company Administrator sees and removes the Company's Guests (#1371) and brings a board in (#1398).
 const guests=at.role==='owner'?`<p class="hm-links"><a class="guests-link" href="guests">${escape(t('guests'))}</a><a class="import-link" href="import">${escape(t('importBoard'))}</a></p>`:'';
 const visibilityChoice=(/** @type {string} */ name)=>`<select id="${name}" name="visibility">`
  +['company','private','public'].map(one=>`<option value="${one}">${escape(t(visibilityWords[/** @type {'company'} */(one)]))}</option>`).join('')+'</select>';
 const listed=boards.filter(board=>!board.template);
 // A board starts blank or from one of the gallery's templates, with its cards unless they are left out.
 const startFrom=templates.length?`<details class="start-template"><summary class="btn">${escape(t('startTemplateButton'))}</summary>`
  +`<label for="board-template">${escape(t('startFrom'))}</label><select id="board-template" name="template"><option value="">${escape(t('blankBoard'))}</option>`
  +templates.map(one=>`<option value="${escape(one.id)}">${escape(one.name)}</option>`).join('')+'</select>'
  +`<label class="toggle"><input type="checkbox" name="cards" value="1" checked> <span>${escape(t('keepCards'))}</span></label></details>`:'';
 // Create new board, in Trello's popover beside its tile (#2360). The form is the page's own, answered by the server.
 const createTile=makes?`<button type="button" class="btile-create" id="create-board-button" aria-haspopup="dialog" aria-expanded="false" aria-controls="create-board">`
  +`<span>${escape(t('createNewBoard'))}</span></button>`:'';
 const gradients=Object.freeze(['dawn','ocean','meadow','dusk']);
 const grounds=Object.freeze(['green','amber','red','violet','blue','sky','teal','rose','indigo','slate',...gradients]);
 const groundWord=(/** @type {string} */ name)=>t(`${gradients.includes(name)?'gradient':'colour'}${name[0].toUpperCase()}${name.slice(1)}`);
 const createPop=makes?`<div class="pop create-pop" id="create-board" role="dialog" aria-modal="false" aria-labelledby="create-board-title" hidden>`
  +`<header class="pop-h"><h2 id="create-board-title">${escape(t('copyBoardButton'))}</h2><button type="button" class="ibtn" id="create-board-close" aria-label="${escape(t('close'))}">${icon('close')}</button></header>`
  +`<form class="pop-body make" method="post" action="boards"><div class="field"><span class="field-label">${escape(t('backgroundLabel'))}</span>`
  +`<div class="create-preview" id="create-preview" aria-hidden="true"></div><div class="bg-swatches" role="radiogroup" aria-label="${escape(t('backgroundLabel'))}">`
  +grounds.map(name=>`<label class="ground" data-ground="${name}" title="${escape(groundWord(name))}"><input type="radio" name="background" value="${name}" aria-label="${escape(groundWord(name))}"><span></span></label>`).join('')+'</div></div>'
  +`<div class="field"><label for="board-name">${escape(t('boardTitle'))}</label>`
  +`<input id="board-name" name="name" type="text" dir="auto" maxlength="200" required autocomplete="off"></div>`
  +`<div class="field"><label for="board-workspace">${escape(t('workspaceLabel'))}</label><select id="board-workspace" disabled><option>${escape(workspace)}</option></select></div>`
  +`<div class="field"><label for="board-visibility">${escape(t('visibility'))}</label>${visibilityChoice('board-visibility')}</div>`
  +startFrom+`<button type="submit" class="btn-primary btn-block">${escape(t('create'))}</button></form></div>`:'';
 const list=collection&&!listed.length?`<p class="empty">${escape(t('noBoardsInCollection'))}</p>`
  :listed.length||makes?`<ul class="boards btiles">${listed.map(link).join('')}${!collection&&createTile?`<li class="btile-create-item">${createTile}</li>`:''}</ul>`
  :`<p class="empty">${escape(t(at.role===guest?'noGuestBoards':'noBoards'))}</p>`;
 const error=said?`<p class="error" role="alert">${escape(said)}</p>`:'';
 // The templates' gallery (#1383): each opened to see it, and made into a board here.
 const gallery=templates.length?`<section class="templates hm-sec" id="templates" aria-labelledby="templates-title"><div class="hm-sec-h">${icon('template')}<h2 id="templates-title">${escape(t('templates'))}</h2></div><ul class="template-tiles tpl-grid">`
  +templates.map(one=>`<li class="tpl-tile" data-template="${escape(one.id)}"><a class="bg" href="b/${escape(one.id)}" aria-label="${escape(t('openTemplate',one.name))}"><span class="tag">${escape(t('templateBadge'))}</span></a>`
   +`<div class="bd"><a href="b/${escape(one.id)}"><strong><bdi>${escape(one.name)}</bdi></strong></a>`
   +(makes?`<details><summary>${escape(t('useTemplate'))}</summary><form method="post" action="boards"><input type="hidden" name="template" value="${escape(one.id)}">`
    +`<label for="from-${escape(one.id)}-name">${escape(t('boardName'))}</label><input id="from-${escape(one.id)}-name" name="name" type="text" dir="auto" maxlength="200" required autocomplete="off" value="${escape(one.name)}">`
    +`<label for="from-${escape(one.id)}-visibility">${escape(t('visibility'))}</label>${visibilityChoice(`from-${escape(one.id)}-visibility`)}`
    +`<label class="toggle"><input type="checkbox" name="cards" value="1" checked> <span>${escape(t('keepCards'))}</span></label>`
    +`<p class="note">${escape(t('fromTemplateSaid'))}</p><button type="submit">${escape(t('copyBoardButton'))}</button></form></details>`:'')+'</div></li>').join('')
  +'</ul></section>':'';
 // The boards page filtered by one collection, or showing them all.
 const filter=at.role!==guest&&collections.length?`<form class="collection-filter" method="get" action="./"><label for="collection-filter">${escape(t('collection'))}</label>`
  +`<select id="collection-filter" name="collection"><option value="">${escape(t('allCollections'))}</option>`
  +collections.map(one=>`<option value="${escape(one.id)}"${one.id===collection?.id?' selected':''}>${escape(one.name)}</option>`).join('')+'</select>'
  +`<button type="submit">${escape(t('filterBoards'))}</button></form>`:'';
 const heading=collection?`<h2 class="boards-title"><bdi>${escape(collection.name)}</bdi></h2>`:'';
 const managed=at.role===guest?'':`<details class="collections"${collection?' open':''}><summary>${escape(t('collectionsCount',String(collections.length)))}</summary>`
  +(collections.length?`<ul class="collection-list">${collections.map(one=>`<li data-collection="${escape(one.id)}">`
   +(makes?`<form method="post" action="collections/${escape(one.id)}" class="row"><input name="name" type="text" dir="auto" maxlength="100" required value="${escape(one.name)}" aria-label="${escape(t('renameCollectionNamed',one.name))}">`
    +`<button type="submit">${escape(t('renameCollection'))}</button></form>`
    +`<form method="post" action="collections/${escape(one.id)}/delete"><button type="submit" class="danger" aria-label="${escape(t('deleteCollectionNamed',one.name))}">${escape(t('delete'))}</button></form>`
    :`<bdi>${escape(one.name)}</bdi>`)
   +` <span class="note">${escape(t('collectionBoards',String(one.boards.length)))}</span></li>`).join('')}</ul>`:`<p class="empty">${escape(t('noCollections'))}</p>`)
  +(makes?`<form method="post" action="collections" class="row make-collection"><label for="collection-name">${escape(t('collectionName'))}</label>`
   +`<input id="collection-name" name="name" type="text" dir="auto" maxlength="100" required autocomplete="off"><button type="submit">${escape(t('makeCollection'))}</button></form>`:'')
  +`<p class="note">${escape(t('collectionsSaid'))}</p></details>`;
 // Home's own rows (#1395): the boards viewed lately, the latest first, and the starred ones; shown only on the whole
 // list, not in one collection. A Guest's boards are of a Company they are not a member of, and said so.
 const tiles=(/** @type {string} */ name,/** @type {string} */ title,/** @type {string} */ iconName,/** @type {Array<Pick<import('./db.mjs').Board,'id'|'name'|'starred'|'background'>>} */ shown)=>shown.length&&!collection
  ?`<section class="hm-sec home-row ${name}" aria-labelledby="${name}-title"><div class="hm-sec-h">${icon(/** @type {any} */(iconName))}<h3 id="${name}-title">${escape(t(title))}</h3></div><ul class="board-tiles btiles">`
   +shown.map(board=>`<li class="btile-cell">${boardTile(t,board)}</li>`).join('')+'</ul></section>':'';
 const rows=tiles('starred-boards','starredBoards','star',listed.filter(board=>board.starred))+tiles('recent','recentlyViewed','clock',recent);
 const closedBoards=closed.length?`<details class="closed-boards"><summary class="btn">${escape(t('closedBoards',String(closed.length)))}</summary><ul class="boards btiles">${closed.map(link).join('')}</ul></details>`:'';
 // The workspace's own block: its Boards, the views and gtmworks's Members and Settings, then its boards and Create new
 // board. A Guest has no workspace of the Company's; their boards are said separately.
 const workspaceRow=at.role===guest?'':`<h2 class="hm-caps">${escape(t('yourWorkspaces'))}</h2><section class="hm-ws-block" aria-label="${escape(t('companyBoards'))}">`
  +`<div class="hm-wsrow"><span class="ws-logo" aria-hidden="true">${escape(initial)}</span><h3><bdi>${escape(workspace)}</bdi></h3><div class="acts">`
  +`<a class="btn" href="./">${icon('board')}${escape(t('navBoards'))}</a><a class="btn" href="views">${icon('card')}${escape(t('views'))}</a>`
  +`<a class="btn" href="${escape(membersHref)}" target="_top">${icon('people')}${escape(t('members'))}</a>${manages?`<a class="btn" href="${escape(settingsHref)}" target="_top">${icon('gear')}${escape(t('settingsTab'))}</a>`:''}</div></div>`
  +`${filter}${heading}${list}${createPop}`
  +(at.role===guest?`<p class="note">${escape(t('guestBoardsSaid'))}</p>`:'')+'</section>';
 const guestBlock=at.role!==guest?'':`<h2 class="hm-caps">${escape(t('guestBoards'))}</h2><section class="hm-ws-block" aria-label="${escape(t('guestBoards'))}"><p class="note">${escape(t('guestBoardsSaid'))}</p>${filter}${heading}${list}</section>`;
 // The left navigation Trello draws (#2360): Boards and Templates, the Company with its pages, and the person's own pages
 // (Trello's account menu is not built yet; its tickets #2353 and #2362 add it, and these links stay until then).
 const nav=`<aside class="hm-side"><nav class="hm-nav" aria-label="${escape(t('navBoards'))}"><ul>`
  +navLink('./','navBoards',true,'board')+navLink('#templates','templates',false,'template')+'</ul></nav>'
  +(at.role===guest?'':`<div class="hm-sep"></div><h2 class="hm-wsh">${escape(t('workspaces'))}</h2><details class="hm-ws"><summary>`
   +`<span class="ws-logo" aria-hidden="true">${escape(initial)}</span><span class="od-truncate"><bdi>${escape(workspace)}</bdi></span>${icon('chevron')}</summary><ul>`
   +navLink('./','navBoards',true,'board')+navLink('views','views',false,'card')
   +navLink(membersHref,'members',false,'people',true)+(manages?navLink(settingsHref,'settingsTab',false,'gear',true):'')+'</ul></details>')
  +`<div class="hm-sep"></div><nav class="hm-nav" aria-label="${escape(t('yourPages'))}"><ul>`
  +navLink('cards','myCards',false,'card')+navLink('activity','myActivity',false,'clock')+(at.role===guest?navLink('views','companyViews',false,'card'):'')+navLink('settings','settingsTab',false,'gear')+'</ul></nav></aside>';
 return page(at,t('planBoards'),`<main class="home hm-wrap" id="hm-main">${nav}<div class="hm-content">`
  +`<h1 class="visually-hidden">${escape(t('planBoards'))}</h1>${guests}${error}${gallery}${rows}${workspaceRow}${guestBlock}${closedBoards}${managed}`
  +'</div></main>',writes(at.role),'home',{layout},shortcuts);
}
/**
 * A board's tile on Home (#1395): its name on its background (a colour, an uploaded image or a library photo's small
 * size), marked when the person starred it, opening the board; a library photo with its credit beside it. @param {(name:string,...values:string[])=>string} t
 * @param {Pick<import('./db.mjs').Board,'id'|'name'|'starred'|'background'>} board
 */
function boardTile(t,board) {
 const ground=board.background??null;
 const image=ground&&'image' in ground?`api/files/${ground.image}`:ground&&'photo' in ground?ground.photo.thumb:null;
 const look=ground&&'colour' in ground?` data-ground="${escape(ground.colour)}"`
  :image?` data-ground="image" style="${escape(`--board-image:url("${image.replace(/["\\]/g,'\\$&')}")`)}"`:'';
 return `<div class="btile"><button type="button" class="star" data-star-board="${escape(board.id)}" aria-pressed="${board.starred}" aria-label="${escape(t(board.starred?'unstarBoardNamed':'starBoardNamed',board.name))}">${board.starred?'★':'☆'}</button>`
  +`<a class="btile-link" href="b/${escape(board.id)}" aria-label="${escape(t(board.starred?'openStarredBoard':'openBoard',board.name))}">`
  +`<span class="bg"${look}></span><span class="nm"><bdi>${escape(board.name)}</bdi></span></a></div>`
  +(ground&&'photo' in ground?photoCredit(t,ground.photo):'');
}
/**
 * A library photo's attribution beside its tile, as on its board (#1382): "Photo by <its photographer> on <the library>",
 * each linked, outside the link that opens the board. @param {(name:string,...values:string[])=>string} t
 * @param {{by:string,byLink:string,link:string}} photo
 */
function photoCredit(t,photo) {
 const library=(()=>{ try { const url=new URL(photo.link); return `${url.origin}/?${url.searchParams}`; } catch { return photo.link; } })();
 const out=(/** @type {string} */ href,/** @type {string} */ text)=>`<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(text)}</a>`;
 const parts=[`<bdi>${out(photo.byLink,photo.by)}</bdi>`,out(library,t('photoLibraryName'))];
 return `<p class="photo-credit">${escape(t('photoBy','{0}','{1}')).replace(/\{([01])\}/g,(_,at)=>parts[Number(at)])}</p>`;
}
/**
 * The way between a person's own pages (#1395): Home (the Company's boards), their cards, their activity and their
 * settings, the one they are on marked, and their Company views (#1389); on the search page (#1390), none. @param {(name:string,...values:string[])=>string} t @param {'home'|'search'|'views'|MePage} on
 */
const meNav=(t,on)=>`<nav class="me-nav" aria-label="${escape(t('yourPages'))}">`
 +[['home','./','homeTab'],['cards','cards','myCards'],['activity','activity','myActivity'],['views','views','companyViews'],['settings','settings','settingsTab']]
  .map(([name,href,word])=>`<a href="${href}" id="nav-${name}"${name===on?' aria-current="page"':''}>${escape(t(word))}</a>`).join('')+'</nav>';
/** @typedef {'profile'|'cards'|'activity'|'settings'} MePage */
/** The account pages' sidebar (#2362), in Trello's order: each page's address, its icon and its word. */
const accountPages=[['profile','user','profileTab'],['activity','history','myActivity'],['cards','card','myCards'],['settings','gear','settingsTab']];
/** The Company Role each standing is said by (#2362), and the theme and language a person reads on their Settings. */
const companyRoleWords={owner:'companyRoleOwner',manager:'companyRoleManager',contributor:'companyRoleContributor',viewer:'companyRoleViewer',guest:'companyRoleGuest'};
const themeWords={light:'themeLight',dark:'themeDark',device:'themeSystem'};
const languageWords={en:'languageEnglish',ar:'languageArabic'};
/** A person's face, by the initials of their name, as the board draws it. @param {string} name */
const initialsOf=name=>[...name.trim().split(/\s+/).slice(0,2).map(word=>[...word][0]??'')].join('').toUpperCase()||'?';
/**
 * One of a person's account pages (#2362), in Trello's settings frame: the Personal Settings sidebar with the page they
 * are on marked, the way back to the Company's boards, and the page itself. The frame collapses to the page alone, and on
 * a phone it opens that way. The words are in home.*.json; page/me.js moves the focus and the frame.
 * @param {import('./contract.mjs').GateAt} at @param {MePage} view @param {string} title @param {string} inner
 * @param {{colourBlind:boolean,shortcuts:boolean}} settings
 */
function accountPage(at,view,title,inner,settings) {
 const t=wordsOf(at.language);
 return page(at,title,`<div class="st-page"><div class="st-app" id="st-app">`
  +`<a class="st-skip visually-hidden" href="${view}#mine">${escape(t('skipToContent'))}</a>`
  +`<aside class="st-side" id="st-side"><h2 class="st-h">${escape(t('personalSettings'))}</h2>`
  +`<nav class="st-nav" aria-label="${escape(t('personalSettings'))}">`
  +accountPages.map(([name,icon,word])=>`<a href="${name}"${name===view?' aria-current="page"':''} id="nav-${name}">${accountIcons[icon]}<span>${escape(t(word))}</span></a>`).join('')
  +`</nav></aside>`
  +`<button type="button" class="st-collapse" id="st-collapse" aria-expanded="true" aria-controls="st-side" aria-label="${escape(t('collapseSidebar'))}" data-collapse="${escape(t('collapseSidebar'))}" data-expand="${escape(t('expandSidebar'))}">${accountIcons.chevLeft}</button>`
  +`<main class="st-main${settings.colourBlind?' colour-blind':''}" id="mine" data-page="${view}" tabindex="-1"><div class="st-in">${inner}</div></main>`
  +`<a class="st-close" href="./" aria-label="${escape(t('close'))}" title="${escape(t('close'))}">${accountIcons.close}</a>`
  +`</div></div>`,writes(at.role),'me',null,settings.shortcuts);
}
/**
 * Profile and Visibility (#2362), as Trello draws it: the person's face and name, what people on their boards see, and
 * the name and Role gtmworks keeps. The username and bio Trello edits here are gtmworks's own account facts, with no
 * code behind them yet: the page draws what exists (#2350's rule).
 * @param {import('./contract.mjs').GateAt} at @param {string} name
 */
function profileBody(at,name) {
 const t=wordsOf(at.language);
 const role=t(companyRoleWords[/** @type {keyof typeof companyRoleWords} */(at.role)]??'companyRoleGuest');
 return `<h1 class="visually-hidden">${escape(t('profileTab'))}</h1>`
  +`<section class="prof-banner" aria-label="${escape(t('profileTab'))}">${name?`<span class="face" aria-hidden="true">${escape(initialsOf(name))}</span>`:''}`
  +`<span class="who"><strong>${escape(name)}</strong><span>${escape(role)}</span></span></section>`
  +`<p class="st-lede">${escape(t('profileSaid'))}</p>`
  +`<h2 class="prof-h">${escape(t('manageInfo'))}</h2><p>${escape(t('profileNote'))}</p>`
  +`<h2 class="prof-h">${escape(t('aboutYou'))}</h2><dl class="prof-list"><div><dt>${escape(t('profileName'))}</dt><dd>${escape(name)}</dd></div><div><dt>${escape(t('role'))}</dt><dd>${escape(role)}</dd></div></dl>`;
}
/**
 * Settings (#2362), as Trello draws them: Notifications, the theme and language gtmworks keeps (said here, changed in
 * gtmworks's account menu), and Accessibility's colour-blind friendly mode and keyboard shortcuts. page/me.js reads the
 * email notifications into Notifications and saves the colour-blind choice; the shortcuts button opens the dialog.
 * @param {import('./contract.mjs').GateAt} at @param {{colourBlind:boolean,shortcuts:boolean}} settings
 */
function settingsBody(at,settings) {
 const t=wordsOf(at.language);
 return `<h1 class="st-title">${escape(t('settingsTab'))}</h1>`
  +`<section class="set-sec" id="settings-notifications" aria-labelledby="settings-notifications-title" hidden><h2 id="settings-notifications-title">${escape(t('notificationsTitle'))}</h2><div class="bell-email" id="settings-email"></div></section>`
  +`<section class="set-sec" aria-labelledby="appearance-title"><h2 id="appearance-title">${escape(t('theme'))}</h2>`
  +`<div class="set-row"><span class="set-field"><span class="set-helper" id="theme-said">${escape(t('themeSaid'))}</span></span>`
  +`<span class="set-value" aria-describedby="theme-said">${escape(t(themeWords[/** @type {keyof typeof themeWords} */(at.theme)]??'themeSystem'))}</span></div></section>`
  +`<section class="set-sec" aria-labelledby="language-title"><h2 id="language-title">${escape(t('language'))}</h2>`
  +`<div class="set-row"><span class="set-field"><span>${escape(t('languageSaid'))}</span></span><span class="set-value">${escape(t(languageWords[at.language]))}</span></div></section>`
  +`<section class="set-sec" aria-labelledby="accessibility-title"><h2 id="accessibility-title">${escape(t('accessibility'))}</h2>`
  +`<div class="set-row"><span class="set-field"><label for="colour-blind-setting">${escape(t('colourBlind'))}</label><span class="set-helper" id="colour-blind-said">${escape(t('colourBlindSaid'))}</span></span>`
  +`<input type="checkbox" class="st-toggle" id="colour-blind-setting" aria-describedby="colour-blind-said"${settings.colourBlind?' checked':''}></div>`
  +`<div class="set-row"><span class="set-field"><span>${escape(t('shortcutsTitle'))}</span><span class="set-helper">${escape(t('shortcutsSaid'))}</span></span>`
  +`<button type="button" class="st-btn" id="shortcuts-setting" data-open-shortcuts>${accountIcons.keyboard}${escape(t('shortcutsTitle'))}</button></div></section>`;
}
/**
 * A person's own pages (#1395, #2362): Profile and Visibility, their cards (every open Plan card they are a member of,
 * with its filters and sorts), their activity (what they did across the boards they read) and their settings. Their cards
 * and activity are read from the API and drawn by page/me.js; their settings save the colour-blind friendly mode for them
 * alone. Drawn in the Trello settings frame, in colour-blind mode when the person turned it on.
 * @param {import('./contract.mjs').GateAt} at @param {MePage} which
 * @param {{colourBlind:boolean,shortcuts:boolean}} settings @param {{name?:string}} [more] the person's name, for Profile
 */
export function mePage(at,which,settings,{name=''}={}) {
 const t=wordsOf(at.language);
 const title=t({profile:'profileTab',cards:'myCards',activity:'myActivity',settings:'settingsTab'}[which]);
 const inner=which==='profile'?profileBody(at,name)
  :which==='settings'?settingsBody(at,settings)
  :`<h1 class="st-title">${escape(title)}</h1>${which==='cards'?`<p class="st-lede">${escape(t('cardsSaid'))}</p>`:''}<div id="mine-body"><p class="empty">…</p></div>`;
 return accountPage(at,which,title,inner,settings);
}
/**
 * Company views (#1389): a table or a calendar of the Plan cards across the boards the person picks, which
 * page/company-views.js reads from the API and draws, with the boards to pick and the view to show. In colour-blind
 * mode when the person turned it on. @param {import('./contract.mjs').GateAt} at @param {{colourBlind:boolean,shortcuts:boolean}} settings
 */
export function companyViewsPage(at,settings) {
 const t=wordsOf(at.language);
 // Trello's workspace Table and Calendar (#2360): full width, under its own head with the filter and the way back, drawn by
 // page/company-views.js from the API (store/company-views.mjs).
 return page(at,t('companyViews'),`<main class="wv company-views${settings.colourBlind?' colour-blind':''}" id="company-views"><div id="company-views-body"><p class="empty">…</p></div></main>`,writes(at.role),'company-views',null,settings.shortcuts);
}
/**
 * The search's operators, as its help lists them in the reading's order (#1390, ../search-query.mjs): each as it is
 * written, what pressing it adds to the search, and its words. The last two lines are about every operator.
 */
const searchHelp=/** @type {const} */([['@membername','@','searchOpMember'],['#labelname','#','searchOpLabel'],['board:id','board:','searchOpBoard'],['list:name','list:','searchOpList'],
 ['has:attachments','has:attachments','searchOpHas'],['has:checklists','has:checklists','searchOpHasMore'],['due:day','due:day','searchOpDue'],['created:day','created:day','searchOpCreated'],['edited:day','edited:day','searchOpEdited'],
 ['description:','description:','searchOpParts'],['is:open','is:open','searchOpOpen'],['is:complete','is:complete','searchOpComplete'],['is:incomplete','is:incomplete','searchOpIncomplete'],
 ['is:archived','is:archived','searchOpArchived'],['is:starred','is:starred','searchOpStarred'],['sort:created','sort:created','searchOpSort'],['-has:members','-has:members','searchOpNot'],['"…"','"','searchOpQuotes']]);
/**
 * The search page (#1390): what was searched, in a box to search again, the page's own filters as the reading records
 * them (last updated, a board, closed boards and archived cards, starred boards only, card descriptions, the sort) in
 * the same form, so the page's address holds them; the cards and boards found, which page/search.js reads from the API
 * and draws; the person's saved searches and the button that saves the one the page is on (#1865), which
 * page/saved-searches.js reads from the API and draws; and the operators' help, each pressed to add it to the search. In
 * colour-blind mode when the person turned it on.
 * @param {import('./contract.mjs').GateAt} at @param {string} q @param {{colourBlind:boolean,shortcuts:boolean}} settings
 */
export function searchPage(at,q,settings) {
 const t=wordsOf(at.language);
 const choice=(/** @type {string} */ name,/** @type {string} */ label,/** @type {Array<[string,string]>} */ options)=>`<span class="search-choice"><label for="search-${name}">${escape(t(label))}</label> <select id="search-${name}" name="${name}">`
  +options.map(([value,word])=>`<option value="${value}">${escape(t(word))}</option>`).join('')+'</select></span>';
 const box=(/** @type {string} */ name,/** @type {string} */ label,checked=false)=>`<label class="search-choice"><input type="checkbox" id="search-${name}" name="${name}" value="1"${checked?' checked':''}> ${escape(t(label))}</label>`;
 return page(at,t('searchTitle'),`${meNav(t,'search')}<main class="home search-page${settings.colourBlind?' colour-blind':''}" id="search-page"><header><h1>${escape(t('searchTitle'))}</h1></header>`
  +`<form class="search-form" id="search-form" role="search" method="get" action="search"><div class="search-row"><label class="visually-hidden" for="search-page-q">${escape(t('search'))}</label>`
  +`<input type="search" id="search-page-q" name="q" dir="auto" maxlength="500" autocomplete="off" value="${escape(q)}" placeholder="${escape(t('searchPagePlaceholder'))}">`
  +`<button type="submit" class="primary">${escape(t('search'))}</button>`
  // Saved searches (#1865): page/saved-searches.js shows the one that fits the search the page is on.
  +`<button type="button" id="search-save" hidden>${escape(t('savedSearchSave'))}</button><span class="note search-is-saved" id="search-is-saved" tabindex="-1" hidden>${escape(t('savedSearchIsSaved'))}</span></div>`
  +`<div class="search-filters">${choice('updated','searchByUpdated',[['','searchUpdatedAny'],['day','searchUpdatedDay'],['week','searchUpdatedWeek'],['month','searchUpdatedMonth'],['year','searchUpdatedYear']])}`
  // A board picked by its name, its recently opened ones first (#1866): page/search.js fills the choices it reads.
  +`<span class="search-choice search-board-choice"><label for="search-board">${escape(t('searchByBoard'))}</label> <input type="search" id="search-board-find" dir="auto" maxlength="200" autocomplete="off" placeholder="${escape(t('searchFindBoard'))}" aria-label="${escape(t('searchFindBoard'))}">`
  +` <select id="search-board" name="board"><option value="">${escape(t('searchFindBoard'))}</option></select></span>${box('closed','searchClosed')}${box('starred','searchStarredOnly')}`
  // Descriptions are searched unless turned off: the box sends 1, and its hidden twin 0 when it is not checked.
  +`<input type="hidden" name="descriptions" value="0" id="search-descriptions-off">${box('descriptions','searchDescriptions',true)}`
  +`${choice('sort','searchSort',[['','searchSortEdited'],['created','searchSortCreated'],['due','searchSortDue']])}`
  +`<button type="button" id="search-clear">${escape(t('searchClearAll'))}</button></div><p class="note">${escape(t('searchCardsOnly'))}</p></form>`
  +`<section class="saved-searches" id="saved-searches" aria-labelledby="saved-searches-title" hidden><h2 id="saved-searches-title">${escape(t('savedSearches'))}</h2><ul id="saved-searches-list"></ul></section>`
  +`<p class="note" id="search-said" role="status" aria-live="polite"></p><div id="search-results"></div>`
  +`<details class="search-help" id="search-help"><summary>${escape(t('searchHelp'))}</summary><p class="note">${escape(t('searchHelpSaid'))}</p><dl>`
  +searchHelp.map(([shown,added,word])=>`<dt><button type="button" class="search-op" data-op="${escape(added)}" aria-label="${escape(t('searchOpUse',shown))}"><code dir="ltr">${escape(shown)}</code></button></dt><dd>${escape(t(word))}</dd>`).join('')
  +'</dl></details></main>',writes(at.role),'saved-searches',null,settings.shortcuts);
}
const visibilityWords=/** @type {const} */({private:'visibilityPrivate',company:'visibilityCompany',public:'visibilityPublic'});
/**
 * One board: its name, the person's role on it, its visibility and its people (public/app.js draws the Share dialog),
 * and its lists and Plan cards, which public/app.js draws from the API. Only its Members and Admins are offered changes.
 * @param {import('./contract.mjs').GateAt} at @param {import('./db.mjs').Access} board
 * @param {string|null} card the Plan card open on it, or null @param {{colourBlind:boolean,shortcuts:boolean,layout?:unknown}} settings
 */
export function boardPage(at,board,card,settings) {
 const t=wordsOf(at.language);
 // A person's Drawer (#1394) is named in their own words, whatever its row is called.
 const name=board.drawer?t('drawer'):board.name;
 const role=board.role?t('yourRole',t(roleWords[board.role])):t(at.role===visitor?'publicReadOnly':'notOnBoard');
 return page(at,name,`<main class="board${settings.colourBlind?' colour-blind':''}" id="board" data-board="${escape(board.id)}"${card?` data-card="${escape(card)}"`:''} data-person="${escape(at.person)}" data-role="${escape(board.role??'')}" data-member="${board.member}" data-frame="${escape(at.prefix.replace(/\/addon$/,''))}"`
  +` data-visibility="${escape(board.visibility)}" data-visitor="${at.role===visitor}" data-closed="${board.closed}" data-photos="${at.photos===true}"${at.docs?` data-docs="${escape(at.docs)}"`:''} data-receiving="${Boolean(at.receiving)}"${board.drawer?' data-drawer="true"':''}${at.map?` data-map="${escape(JSON.stringify(at.map))}"`:''}>${at.role===visitor?'':`<a class="back" href="./">${escape(t('allBoards'))}</a>`}<header class="board-head">`
  // A Drawer (#1810) is its owner's alone: no role, Share, Join board or visibility in its head.
  +`<h1 id="board-name"><bdi>${escape(name)}</bdi></h1>${board.drawer?'':`<p class="role" id="your-role">${escape(role)}</p>`}<div class="board-tools" id="board-tools"></div>`
  +`<p class="live" id="live" data-live="${at.role===visitor?'off':'opening'}" data-open="${escape(t('live'))}" data-reconnecting="${escape(t('liveReconnecting'))}" data-closed="${escape(t('liveClosed'))}" aria-live="polite"></p></header>`
  +`<div class="canvas" id="canvas"></div></main>`,!board.closed&&(board.role==='admin'||board.role==='member'),'start',at.role===visitor?null:{layout:settings.layout??null},settings.shortcuts);
}
/** The Markdown of a description drawn as elements, as page/description.js draws it, for a page with no scripts. @param {string} markdown */
function markdownOf(markdown) {
 const read=/** @type {(text:string)=>any[]} */(/** @type {any} */(globalThis).planBoardMarkdown.read);
 const inline=(/** @type {any[]} */ pieces)=>pieces.map(piece=>{
  switch(piece.kind) {
   case 'text': return escape(piece.text);
   case 'break': return '<br>';
   case 'strong': return `<strong>${inline(piece.inline)}</strong>`;
   case 'em': return `<em>${inline(piece.inline)}</em>`;
   case 'del': return `<del>${inline(piece.inline)}</del>`;
   case 'code': return `<code>${escape(piece.text)}</code>`;
   case 'link': return `<a href="${escape(piece.href)}" target="_blank" rel="noopener noreferrer">${inline(piece.inline)}</a>`;
   case 'image': return `<img src="${escape(piece.src)}" alt="${escape(piece.alt)}" loading="lazy">`;
   case 'mention': case 'agent': return `<bdi class="mention">@${escape(piece.name)}</bdi>`;
   default: return '';
  }
 }).join('');
 const block=(/** @type {any} */ part)=>{
  switch(part.kind) {
   case 'heading': return `<p class="heading h${part.level}" role="heading" aria-level="${3+part.level}" dir="auto">${inline(part.inline)}</p>`;
   case 'paragraph': return `<p dir="auto">${inline(part.inline)}</p>`;
   case 'list': return `<${part.ordered?'ol':'ul'} dir="auto"${part.ordered&&part.start!==1?` start="${part.start}"`:''}>${part.items.map((item)=>(`<li>${item.map(block).join('')}</li>`)).join('')}</${part.ordered?'ol':'ul'}>`;
   case 'quote': return `<blockquote>${part.blocks.map(block).join('')}</blockquote>`;
   case 'code': return `<pre dir="ltr"><code>${escape(part.text)}</code></pre>`;
   case 'rule': return '<hr>';
   default: return '';
  }
 };
 return read(markdown).map(block).join('');
}
/**
 * A Plan card's embed view (#1789): its front (its labels, its name, its badges and its members) and its description,
 * read-only, with a link that opens the card. It is a page of its own, with no scripts, so another site's frame holds
 * nothing to press; who reads it follows its board, as the card's own address does.
 * @param {import('./contract.mjs').GateAt} at
 * @param {{id:string,name:string|null,start:string|null,due:string|null,complete:boolean,description:string|null,
 *  labels:Array<{name:string,colour:string}>,members:Array<{id:string,name:string}>,board:{id:string,name:string},
 *  mirror?:{hidden:boolean,id?:string,name?:string,due?:string|null,complete?:boolean,labels?:Array<{name:string,colour:string}>}}} card
 */
export function cardEmbedPage(at,card) {
 const t=wordsOf(at.language);
 const scheme=at.theme==='device'?'light dark':at.theme;
 const locale=at.language==='ar'?'ar-EG':'en';
 // A mirror shows the card it mirrors, as its own view does: that card's name, labels, dates and state when the person
 // reads its board, and nothing of it but that it is hidden when they do not.
 const mirror=card.mirror??null;
 const hidden=mirror?.hidden===true;
 const shown=mirror&&!hidden?mirror:null;
 const name=shown?shown.name??'':hidden?t('mirrorHidden'):card.name??'';
 const labels=shown?shown.labels??[]:hidden?[]:card.labels;
 const start=shown?null:card.start, due=shown?shown.due:card.due, complete=shown?Boolean(shown.complete):card.complete;
 const members=mirror?[]:card.members;
 const description=mirror?null:card.description;
 const open=shown?.id??card.id;
 const short=(/** @type {string} */ iso)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short'}).format(new Date(iso));
 const dates=()=>{
  if(!start&&!due) return '';
  const now=Date.now(), at=due?Date.parse(due):null;
  const state=complete?'done':at===null?'start':at<now?'overdue':at-now<86400000?'soon':'due';
  const text=start&&due?t('datesFromTo',short(start),short(due)):due?short(due):t('startsOn',short(start));
  const said=/** @type {Record<string,string>} */({start:text,done:t('dueDone',text),overdue:t('dueOverdue',text),soon:t('dueSoon',text),due:t('dueOn',text)})[state];
  return `<span class="badge dates-badge ${state}" data-state="${state}" role="img" aria-label="${escape(said)}" title="${escape(said)}"><span class="clock" aria-hidden="true"></span><span aria-hidden="true">${escape(text)}</span></span>`;
 };
 const initials=(/** @type {string} */ person)=>[...person.trim().split(/\s+/).slice(0,2).map(word=>[...word][0]??'')].join('').toUpperCase()||'?';
 const labelsAt=labels.length?`<ul class="front-labels named" aria-label="${escape(t('labels'))}">${labels.map(label=>{
  const colour=colours.find(one=>one.name===label.colour)??colours[0];
  return `<li><span class="chip label pattern-${escape(colour.hue)}" style="--label: ${escape(colour.value)}; --ink: ${escape(colour.ink)}">${label.name?`<bdi dir="auto">${escape(label.name)}</bdi>`:''}</span></li>`;
 }).join('')}</ul>`:'';
 const faces=members.length?`<ul class="faces front-faces" aria-label="${escape(t('members'))}">${members.map(person=>`<li><span class="face small" role="img" title="${escape(person.name)}" aria-label="${escape(person.name)}" data-initials="${escape(initials(person.name))}"></span></li>`).join('')}</ul>`:'';
 return `<!doctype html><html lang="${at.language}" dir="${at.language==='ar'?'rtl':'ltr'}" style="color-scheme:${scheme}" data-theme="${at.theme}"><head><meta charset="utf-8">`
  +`<meta name="viewport" content="width=device-width, initial-scale=1"><base href="${escape(at.prefix)}/"><title>${escape(name)}</title>`
  +`<link rel="stylesheet" href="${assetsPath}/tokens.css">${styleParts.map(area=>`<link rel="stylesheet" href="${assetsPath}/styles/${area}.css">`).join('')}<link rel="stylesheet" href="${assetsPath}/fronts.css"><link rel="stylesheet" href="${assetsPath}/card-embed.css">`
  +`</head><body class="card-embed"><main class="card-embed-window" id="card-embed" data-board="${escape(card.board.id)}" data-card="${escape(card.id)}">`
  +labelsAt+`<h1 class="card-title" dir="auto"><bdi>${escape(name)}</bdi></h1>`
  +`<div class="badges">${dates()}${description?`<span class="badge-description" role="img" aria-label="${escape(t('hasDescription'))}" title="${escape(t('hasDescription'))}"></span>`:''}${faces}</div>`
  +(description?`<section class="card-description"><div class="markdown">${markdownOf(description)}</div></section>`:'')
  +(hidden?'':`<a class="button" id="embed-open" href="${escape(at.prefix.replace(/\/addon$/,''))}/c/${escape(open)}" target="_blank" rel="noopener noreferrer">${escape(t('openCardAction'))}</a>`)
  +'</main></body></html>';
}
/**
 * A private board's address opened by a Member of the Company who is not on it: nothing of the board is shown, and
 * they may ask its Admins to join.
 * @param {import('./contract.mjs').GateAt} at @param {{id:string,asked?:boolean,closed?:boolean}} board @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function privatePage(at,board,shortcuts=true) {
 const t=wordsOf(at.language);
 const ask=board.asked?`<p class="asked" role="status">${escape(t('askedToJoin'))}</p>`
  // A closed board takes no request until it is reopened (#1381).
  :board.closed?`<p class="asked" role="status">${escape(t('closedNoRequests'))}</p>`
  :`<form method="post" action="b/${escape(board.id)}/ask"><button type="submit">${escape(t('askToJoin'))}</button></form>`;
 return page(at,t('privateBoard'),`<main class="home closed"><a class="back" href="./">${escape(t('allBoards'))}</a><h1>${escape(t('privateBoard'))}</h1>`
  +`<p>${escape(t('privateBoardSaid'))}</p>${ask}</main>`,undefined,'',null,shortcuts);
}
/**
 * An invite link opened by a Member of the Company: the board it leads to and the role it gives them, and a button
 * that joins. @param {import('./contract.mjs').GateAt} at @param {string} token @param {{board:string,name:string,role:keyof typeof roleWords,member:boolean,closed?:boolean}} invitation
 * @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function invitationPage(at,token,invitation,shortcuts=true) {
 const t=wordsOf(at.language);
 // A closed board takes no one by its link until it is reopened (#1381).
 const act=invitation.member?`<a class="button" href="b/${escape(invitation.board)}">${escape(t('openBoard',invitation.name))}</a>`
  :invitation.closed?'':`<form method="post" action="join/${escape(token)}"><button type="submit">${escape(t('joinBoard'))}</button></form>`;
 return page(at,invitation.name,`<main class="home closed"><a class="back" href="./">${escape(t('allBoards'))}</a><h1><bdi>${escape(invitation.name)}</bdi></h1>`
  +`<p>${escape(invitation.member?t('alreadyOnBoard'):invitation.closed?t('closedInvitation'):t('invitedAs',t(roleWords[invitation.role])))}</p>${act}</main>`,undefined,'',null,shortcuts);
}

/**
 * Bringing a board in from another product's export, for a Company Administrator (#1398, spec #1365 stories 99 to 101):
 * page/board-import.js reads the export, matches its people, imports it and draws its report.
 * @param {import('./contract.mjs').GateAt} at @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function importPage(at,shortcuts=true) {
 const t=wordsOf(at.language);
 return page(at,t('importBoard'),`<main class="home import-page" id="import"><a class="back" href="./">${escape(t('allBoards'))}</a><h1>${escape(t('importBoard'))}</h1>`
  +`<p>${escape(t('importSaid'))}</p><div id="import-body"></div></main>`,writes(at.role),'board-import',null,shortcuts);
}
/**
 * The Company's Guests, for a Company Administrator (#1371): each one's name and the boards they are on with their role,
 * and Remove, which takes them off every board and ends their standing in the Company.
 * @param {import('./contract.mjs').GateAt} at @param {Array<{id:string,name:string,boards:Array<{id:string,name:string,role:keyof typeof roleWords}>}>} guests
 * @param {string} [said] what the last removal did @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function guestsPage(at,guests,said='',shortcuts=true) {
 const t=wordsOf(at.language);
 const rows=guests.length?`<ul class="guests" id="guests">${guests.map(one=>`<li data-guest="${escape(one.id)}"><bdi class="who">${escape(one.name)}</bdi>`
  +`<ul class="guest-boards" aria-label="${escape(t('guestBoardsOf',one.name))}">${one.boards.map(board=>`<li><a href="b/${escape(board.id)}"><bdi>${escape(board.name)}</bdi></a>`
  +` <span class="note">${escape(t(roleWords[board.role]))}</span></li>`).join('')||`<li class="note">${escape(t('guestOnNoBoard'))}</li>`}</ul>`
  +`<form method="post" action="guests/${escape(one.id)}/remove"><button type="submit" aria-label="${escape(t('removeGuestNamed',one.name))}">${escape(t('removeGuest'))}</button></form></li>`).join('')}</ul>`
  :`<p class="empty">${escape(t('noGuests'))}</p>`;
 return page(at,t('guests'),`<main class="home guests-page"><a class="back" href="./">${escape(t('allBoards'))}</a><h1>${escape(t('guestsTitle'))}</h1>`
  +`<p>${escape(t('guestsSaid'))}</p>${said?`<p class="said" role="status">${escape(said)}</p>`:''}${rows}</main>`,undefined,'',null,shortcuts);
}

