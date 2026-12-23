import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { quickReactions } from './comments.mjs';
import { guest, visitor } from './contract.mjs';
import { colours } from './labels.mjs';
import { assetsPath, pageScript, sheetsOf } from './assets.mjs';
import { cataloguesOf } from './messages.mjs';
import { ownStickers } from './stickers.mjs';
import { noteFilters } from './store/notifications.mjs';
import { shortcuts as shortcutRows } from './shortcuts.mjs';
import { createWorkspace, popularTemplates, upNextSection, templatesGallery, workspaceExport } from './workspace-pages.mjs';

// The Add-on's pages (#1366, #1370, #1371, #1381, #1701): the frame every page is drawn in, English, left to right and
// dark (ADR 0070), and the Company's boards, one board, a private board, an invite link and the Company's Guests.
const here=dirname(fileURLToPath(import.meta.url));
/** The Add-on's version, from its package. */
export const version=JSON.parse(readFileSync(join(here,'package.json'),'utf8')).version;
/** The Add-on's words: every area's catalogue of messages/, read once (messages.mjs, #1821). */
export const catalogues=cataloguesOf(join(here,'messages'));

/** The Add-on's words, each {n} filled with its value. */
export const wordsOf=()=>(/** @type {string} */ name,/** @type {string[]} */ ...values)=>{
 const said=catalogues.en[name];
 if(said===undefined) throw new Error(`Missing message: ${name}`);
 return said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
};
/**
 * What a page's head names for its script (#2801, #3452): its one bundled script and every chunk it imports, each as a
 * `modulepreload` link, so a browser opening the page cold asks for them all at once (assets.mjs pageScript), then the
 * script itself. The same few pages are drawn again and again, so each is worked out once. @type {Map<string,string>}
 */
const scripts=new Map();
/** @param {string} script @param {boolean} visitor */
const scriptsOf=(script,visitor)=>{
 const key=`${script} ${visitor}`;
 if(!scripts.has(key)) {
  const [own,...chunks]=pageScript(script,visitor);
  scripts.set(key,[own,...chunks].map(path=>`<link rel="modulepreload" href="${assetsPath}${path}">`).join('')
   +`<script type="module" src="${assetsPath}${own}"></script>`);
 }
 return /** @type {string} */(scripts.get(key));
};
export const escape=(/** @type {string} */ text)=>text.replace(/[&<>"']/g,mark=>`&#${mark.charCodeAt(0)};`);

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
 news:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3.5 8v4h2.5l6 3.5v-11L6 8Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M14.5 7.5a3.5 3.5 0 0 1 0 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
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
 download:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M10 3.5v9M6 9l4 4 4-4M4 16.5h12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 flag:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5 17V3.5M5 4h9l-2 3.25L14 10.5H5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 upload:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M10 13V4M6 7.5 10 3.5l4 4M4 16.5h12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 person:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="10" cy="7" r="3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4 16.5c.6-2.9 3-4.5 6-4.5s5.4 1.6 6 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
 home:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3.5 9 10 3.5 16.5 9v7.5h-4.5v-5h-4v5H3.5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
 close:'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
};
const bellOf=t=>`<div class="top-bar" role="banner"><div class="tb-start">`
 +`<button type="button" class="tb-icon" id="tb-apps" aria-haspopup="dialog" aria-expanded="false" aria-label="${escape(t('switchTo'))}" title="${escape(t('switchTo'))}">${topbarIcons.apps}</button>`
 +`<a class="tb-logo" href="./" aria-label="${escape(t('allBoards'))}">${topbarIcons.mark}<span class="tb-word">gtmworks</span></a></div>`
 +`<div class="tb-mid">${searchBoxOf(t)}<button type="button" class="tb-create" id="tb-create" aria-haspopup="dialog" aria-expanded="false" aria-label="${escape(t('createBtn'))}"><span class="tb-create-text">${escape(t('createBtn'))}</span><span class="tb-create-plus" aria-hidden="true">+</span></button></div>`
 +`<div class="tb-end"><button type="button" class="tb-icon" id="tb-news" aria-haspopup="dialog" aria-expanded="false" aria-label="${escape(t('whatsNew'))}" title="${escape(t('whatsNew'))}">${topbarIcons.news}</button><div class="bell-place"><button type="button" class="bell" id="bell" aria-haspopup="dialog" aria-expanded="false" aria-controls="bell-panel" aria-label="${escape(t('notifications'))}">`
 +`<svg class="bell-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 3a6 6 0 0 0-6 6v3.6L4.4 15.4A1 1 0 0 0 5.3 17h13.4a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Zm-2.5 15a2.5 2.5 0 0 0 5 0Z" fill="currentColor"/></svg>`
 +`<span class="bell-count" id="bell-count" hidden>0</span></button>`
 +`<section class="bell-panel" id="bell-panel" role="dialog" aria-modal="false" aria-labelledby="bell-title" aria-busy="true" hidden>`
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
 * their activity, a card, search, the collapse chevron and close.
 */
export const accountIcons={
 history:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.75 8a5.25 5.25 0 1 0 1.6-3.8"/><path d="M2.5 2.75v2.5H5"/><path d="M8 5.25V8l2 1.25"/></svg>',
 card:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M4.5 6.5h5M4.5 9h3"/></svg>',
 chevLeft:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.75 4.5 6.25 8l3.5 3.5"/></svg>',
 close:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
 search:'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.25"/><path d="m10.25 10.25 3.25 3.25"/></svg>',
};
/**
 * A page of the Add-on, English, left to right and dark (ADR 0070). Its script is native ES modules
 * (#1701): app.js on every page, and before it the page's own (`script`), bundled as one script with their chunks (#3452).
 * @param {import('./contract.mjs').GateAt} at @param {string} title @param {string} body
 * @param {boolean} [canChange] @param {''|'start'|'home'|'me'|'board-import'|'company-views'} [script] the page's own module under page/, a board's (`start`),
 * a person's own pages' (`me`, #1395) or the import's (#1398)
 * @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841), read by the shortcuts list and the board
 * @param {string} [heading] the page's name in its head row inside gtmworks's Work page (#3704), its title unless said
 */
export function page(at,title,body,canChange=writes(at.role),script='',shortcuts=true,heading=title) {
 const t=wordsOf();
 // Inside gtmworks's Work page every page of a person's but a board, which draws its own, starts with the Work page's head
 // row (#3704, design-reference-layout): the Work tabs, the page's name, and what the Add-on's own top bar held that
 // gtmworks's frame does not (page/menus.js moves Create, the bell and the information menu into it). It shows there alone
 // (work-pages.css), where gtmworks's own head row is not drawn above it.
 const head=at.role===visitor||script==='start'?'':`<header class="work-head" id="work-head">${workTabsOf(t,at)}<p class="wh-title"><bdi>${escape(heading)}</bdi></p><div class="wh-acts" id="work-head-acts"></div></header>`;
 // The words the page's script draws the board with.
 const said=JSON.stringify(catalogues.en).replace(/</g,'\\u003c');
 // The page's modules run in this order, bundled as one script (assets.mjs, #3452): its own, the board's app, and on a
 // person's page the bell (#1377), the search box beside it (#1390) and the menus; a visitor, who has no person, has none
 // of those. The last, on every page, says the page is wired (#3226): the root element is drawn `data-wired="false"` and
 // page/wired.js sets it.
 // Inside gtmworks's Work page (#3702) the page is marked before it is first drawn, so its own top bar, which gtmworks's
 // head stands for there (public/work-look.css), never shows for a moment and goes: its frame is named `gw-plan`.
 return `<!doctype html><html lang="en" style="color-scheme:dark" data-wired="false"><head><meta charset="utf-8">`
  +`<script>if(window.name==='gw-plan')document.documentElement.dataset.inWork='true'</script>`
  +`<meta name="viewport" content="width=device-width, initial-scale=1"><base href="${escape(at.prefix)}/"><title>${escape(title)}</title>`
  // The page's look as one stylesheet (#2801, assets.mjs sheetsOf), the bell's in it when it shows the bell.
  +`<link rel="stylesheet" href="${assetsPath}/${sheetsOf({bell:at.role!==visitor})}">`
  +scriptsOf(script,at.role===visitor)+`</head>`
  +`<body data-plan-board-version="${escape(version)}" data-role="${escape(at.role)}" data-can-change="${canChange}"${at.companyAi===false?' data-company-ai="off"':''}${at.role===visitor?'':` data-person="${escape(at.person)}" data-shortcuts="${shortcuts?'on':'off'}"`}>${at.role===visitor?'':bellOf(t)}${head}${body}`
  +`<script type="application/json" id="words">${said}</script>`
  +`<script type="application/json" id="colours">${JSON.stringify(colours)}</script>`
  +`<script type="application/json" id="reactions">${JSON.stringify(quickReactions)}</script>`
  +`<script type="application/json" id="stickers">${JSON.stringify(ownStickers)}</script>`
  +`<p class="status" id="status" role="status" aria-live="polite"></p>`
  + (at.role===visitor?'':`<div class="refresh-offer" id="refresh-offer" role="status" aria-live="polite" hidden><span>${escape(t('refreshReady'))}</span><button type="button" class="primary" id="refresh-offer-go">${escape(t('refreshGo'))}</button></div>`)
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
 * The left navigation beside Home and the pages it leads to: the boards' own, and an Administrator's Guests, Reported
 * content and Import (#4184), each marked while it is open. @param {import('./contract.mjs').GateAt} at
 * @param {'boards'|'home'|'collection'|'templates'|'export'|'guests'|'abuse-reports'|'import'} view
 */
function sideOf(at,view) {
 const t=wordsOf();
 const manages=writes(at.role);
 const workspace=at.companyName||t('workspaceWord');
 // The Company's own pages beside the Plan board, opened in gtmworks's place by the frame (#2360): its Members and Settings
 // are gtmworks's, not a second copy drawn here.
 const company=at.prefix.replace(/\/plan\/addon$/,'');
 const membersHref=`${company}/settings?section=members`, settingsHref=`${company}/settings`;
 const icon=(/** @type {keyof typeof homeIcons} */ name)=>homeIcons[name];
 const navLink=(/** @type {string} */ href,/** @type {string} */ word,/** @type {boolean} */ current,/** @type {string} */ iconName,/** @type {boolean} */ external=false)=>
  `<li><a href="${escape(href)}"${current?' aria-current="page"':''}${external?' target="_top"':''}>${icon(/** @type {any} */(iconName))}<span>${escape(t(word))}</span></a></li>`;
 // A Company Administrator sees and removes the Company's Guests (#1371), reads the reports people sent from a board's menu
 // (#2450) and brings a board in (#1398): the left navigation's Install owner group (#3704, design-reference-layout).
 const ownerLinks=at.role==='owner'?navLink('guests','guests',view==='guests','people')+navLink('abuse-reports','reportsTitle',view==='abuse-reports','flag')+navLink('import','importBoard',view==='import','upload'):'';
 // The left navigation (#2360), in the layout's groups (#3704, design-reference-layout: Home): Home and Templates; the
 // Company, named, with its Boards, Views, gtmworks's Members and Settings and an Administrator's Export, and Create
 // Workspace for the install owner; the person's own pages; and an Administrator's Guests, Reported content and Import. A
 // Guest has no Company of theirs: their boards are the first group's.
 const group=(/** @type {string} */ label,/** @type {string} */ links,/** @type {string} */ id)=>links?`<nav class="hm-nav" aria-labelledby="${id}"><h2 class="hm-label" id="${id}"><bdi>${escape(label)}</bdi></h2><ul>${links}</ul></nav>`:'';
 return `<aside class="hm-side"><nav class="hm-nav" aria-label="${escape(t('navBoards'))}"><ul>`
  // Home is the page /plan opens (#3798, design-reference-layout: Home): Boards goes to its Company's boards on it.
  +navLink('./','homeTab',view==='home'||view==='boards','home')+(at.role===guest?navLink('./#company-boards','navBoards',false,'board'):'')+navLink('templates','templates',view==='templates','template')+'</ul></nav>'
  +(at.role===guest?'':group(workspace,navLink('./#company-boards','navBoards',view==='collection','board')+navLink('views','views',false,'card')
   +navLink(membersHref,'members',false,'people',true)+(manages?navLink(settingsHref,'settingsTab',false,'gear',true):'')
   +(at.role==='owner'?navLink('export','exportNav',view==='export','download'):''),'hm-company')
   // Create Workspace (#2458): a Workspace is a Company, which only the install owner makes, on gtmworks's server.
   +(at.makesCompanies?createWorkspace(t,{icon}):''))
  +group(t('navYou'),navLink('cards','myCards',false,'card')+navLink('activity','myActivity',false,'clock')+(at.role===guest?navLink('views','companyViews',false,'card'):navLink(`${settingsHref}?section=account`,'yourAccount',false,'person',true)),'hm-you')
  +group(t('navInstallOwner'),ownerLinks,'hm-owner')+'</aside>';
}
/**
 * One of an Administrator's pages beside that navigation: its name and what is on it.
 * @param {import('./contract.mjs').GateAt} at @param {'guests'|'abuse-reports'|'import'} view @param {string} title @param {string} heading @param {string} body
 * @param {'home'|'board-import'} script @param {boolean} shortcuts @param {boolean} [canChange] @param {string} [look] the page's own classes
 */
export const besideHome=(at,view,title,heading,body,script,shortcuts,canChange=writes(at.role),look='guests-page')=>page(at,title,
 `<main class="home hm-wrap" id="hm-main" data-view="${view}">${sideOf(at,view)}<div class="hm-content hm-page ${look}"><h1>${escape(heading)}</h1>${body}</div></main>`,canChange,script,shortcuts);
/**
 * The Company's boards, the person's starred ones first and marked (#1381), the form that makes one for a Member who may
 * write (from scratch or from a template, #1383), the gallery of the Company's templates the person reads, each made into
 * a board from there, its boards in one collection when one is chosen, its closed boards, each opened to reopen or delete
 * it, and its collections, which a Member who makes boards makes, renames and deletes (#1383). A Guest sees no collection.
 * It is the person's Home (#1395): above the Company's boards, the
 * boards they viewed lately and those they starred, each a tile that opens it; and the way to My cards and My activity.
 * @param {import('./contract.mjs').GateAt} at @param {import('./db.mjs').Board[]} boards @param {string} said what went wrong, or ''
 * @param {import('./db.mjs').Board[]} [closed]
 * Its own states (#2458, workspace-pages.mjs) are its other `view`s: Home's feed (`home`, with `upNext`), the full gallery of
 * templates (`templates`, in one `category` or all) and, for a Company Administrator, the workspace's Export (`export`,
 * with its past `exports`); on the boards, Most popular templates unless the person `dismissed` it.
 * @param {{collections?:Array<{id:string,name:string,boards:string[]}>,collection?:{id:string,name:string}|null,templates?:import('./db.mjs').Board[],shortcuts?:boolean,recent?:Array<Pick<import('./db.mjs').Board,'id'|'name'|'starred'|'background'>>,view?:'boards'|'home'|'templates'|'export',upNext?:any[],dismissed?:boolean,category?:string|null,exports?:any[]}} [more]
 */
export function homePage(at,boards,said='',closed=[],{collections=[],collection=null,templates=[],shortcuts=true,recent=[],view='boards',upNext=[],dismissed=false,category=null,exports=[]}={}) {
 const t=wordsOf();
 const makes=makesBoards(at.role);
 const workspace=at.companyName||t('workspaceWord');
 const initial=[...workspace][0]??'';
 const icon=(/** @type {keyof typeof homeIcons} */ name)=>homeIcons[name];
 const link=(/** @type {import('./db.mjs').Board} */ board)=>`<li class="btile-cell" data-name="${escape(board.name)}" data-active="${escape(board.activeAt??board.madeAt)}">${boardTile(t,board)}</li>`;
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
 // The templates' gallery (#1383): Most popular templates on the boards, with its category and Close (#2458).
 const gallery=popularTemplates(t,templates,{makes,visibilityChoice,icon,dismissed});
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
 // The Company's boards (#3704, design-reference-layout: Home): its name, the bar that searches them by name and sorts
 // them (most or least recently active, A to Z or Z to A, page/home.js) and filters them by collection, then its boards
 // and Create new board. A Guest has no Company of theirs; their boards are said separately.
 const boardsBar=listed.length>1||filter?`<div class="hm-bar"><label class="visually-hidden" for="board-search">${escape(t('searchBoards'))}</label>`
  +`<input id="board-search" type="search" dir="auto" autocomplete="off" placeholder="${escape(t('searchBoards'))}">`
  +`<label class="visually-hidden" for="board-sort">${escape(t('sortBoards'))}</label><select id="board-sort">`
  +['active','inactive','az','za'].map(order=>`<option value="${order}">${escape(t(`sortBoards_${order}`))}</option>`).join('')+`</select>${filter}</div>`
  +`<p class="note" id="board-search-none" role="status" hidden>${escape(t('searchBoardsNone'))}</p>`:'';
 const workspaceRow=at.role===guest?'':`<section class="hm-sec hm-ws-block" id="company-boards" aria-labelledby="company-boards-title">`
  +`<div class="hm-sec-h">${icon('board')}<h2 id="company-boards-title">${escape(t('companyBoardsOf',workspace))}</h2></div>`
  +`${boardsBar}${heading}${list}${createPop}</section>`;
 const guestBlock=at.role!==guest?'':`<section class="hm-sec hm-ws-block" id="company-boards" aria-labelledby="guest-boards-title"><div class="hm-sec-h">${icon('board')}<h2 id="guest-boards-title">${escape(t('guestBoards'))}</h2></div><p class="note">${escape(t('guestBoardsSaid'))}</p>${boardsBar}${heading}${list}</section>`;
 const pageName=t(view==='templates'?'templates':view==='export'?'exportNav':collection?'navBoards':'homeTab');
 return page(at,t('planBoards'),`<main class="home hm-wrap" id="hm-main" data-view="${view}" data-photos="${at.photos===true&&makes}">${sideOf(at,collection?'collection':view)}<div class="hm-content">`
  +(view==='templates'?templatesGallery(t,templates,{category,makes,visibilityChoice,icon,dismissed,workspace:at.companyName??''})
   :view==='export'?workspaceExport(t,exports,{icon})
   // The boards page says in one line what the Plan board is for (#2940, #2789), at its foot: design-reference-layout has no line above Home (#3798).
   // Home (#3798, design-reference-layout: Home), the one page /plan opens: Popular templates, Up next, the starred and
   // the lately viewed boards, then the Company's own; Home's Up next is not drawn inside one collection.
   :`<h1 class="visually-hidden">${escape(t('planBoards'))}</h1>${error}${gallery}${collection||at.role===guest?'':upNextSection(t,upNext,{icon})}${rows}${workspaceRow}${guestBlock}${closedBoards}${managed}<p class="st-lede" id="boards-purpose">${escape(t('planBoardsPurpose'))}</p>`)
  +'</div></main>',writes(at.role),'home',shortcuts,pageName);
}
/**
 * A board's tile on Home (#1395): its name on its background (a colour, an uploaded image or a library photo's small
 * size), marked when the person starred it, opening the board; a library photo with its credit beside it. @param {(name:string,...values:string[])=>string} t
 * @param {Pick<import('./db.mjs').Board,'id'|'name'|'starred'|'background'>&{visibility?:string}} board
 */
function boardTile(t,board) {
 const ground=board.background??null;
 const kind=/** @type {keyof typeof visibilityWords|undefined} */(board.visibility);
 const seen=kind&&visibilityWords[kind]?`<span class="vis" data-visibility="${escape(kind)}">${escape(t(visibilityWords[kind]))}</span>`:'';
 const image=ground&&'image' in ground?`api/files/${ground.image}`:ground&&'photo' in ground?ground.photo.thumb:null;
 const look=ground&&'colour' in ground?` data-ground="${escape(ground.colour)}"`
  :image?` data-ground="image" style="${escape(`--board-image:url("${image.replace(/["\\]/g,'\\$&')}")`)}"`:'';
 return `<div class="btile"><button type="button" class="star" data-star-board="${escape(board.id)}" aria-pressed="${board.starred}" aria-label="${escape(t(board.starred?'unstarBoardNamed':'starBoardNamed',board.name))}">${board.starred?'★':'☆'}</button>`
  +`<a class="btile-link" href="b/${escape(board.id)}" aria-label="${escape(t(board.starred?'openStarredBoard':'openBoard',board.name))}">`
  +`<span class="bg"${look}></span><span class="nm"><bdi>${escape(board.name)}</bdi></span>${seen}</a></div>`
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
 * Company views (#1389): a table or a calendar of the Plan cards across the boards the person picks, which
 * page/company-views.js reads from the API and draws, with the boards to pick and the view to show. In colour-blind
 * mode when the person turned it on. @param {import('./contract.mjs').GateAt} at @param {{colourBlind:boolean,shortcuts:boolean}} settings
 */
export function companyViewsPage(at,settings) {
 const t=wordsOf();
 // Trello's workspace Table and Calendar (#2360): full width, under its own head with the filter and the way back, drawn by
 // page/company-views.js from the API (store/company-views.mjs).
 return page(at,t('companyViews'),`<main class="wv company-views${settings.colourBlind?' colour-blind':''}" id="company-views"><div id="company-views-body" aria-busy="true"><p class="empty">…</p></div></main>`,writes(at.role),'company-views',settings.shortcuts);
}
const visibilityWords=/** @type {const} */({private:'visibilityPrivate',company:'visibilityCompany',public:'visibilityPublic'});
/**
 * One board: its name, the person's role on it, its visibility and its people (public/app.js draws the Share dialog),
 * and its lists and Plan cards, which public/app.js draws from the API. Only its Members and Admins are offered changes.
 * @param {import('./contract.mjs').GateAt} at @param {import('./db.mjs').Access} board
 * @param {string|null} card the Plan card open on it, or null @param {{colourBlind:boolean,shortcuts:boolean,aiActs?:boolean}} settings
 */
/** The address of the Plan board in gtmworks's frame, the gate's prefix without its `/addon`. @param {import('./contract.mjs').GateAt} at */
const frameOf=at=>at.prefix.replace(/\/addon$/,'');
/**
 * The Work page's two tabs (#3702, design-reference-layout: Work › Plan), which start the page's one head row inside
 * gtmworks's Work page: a board's, and every other page's of a person's (#3704). @param {(name:string,...values:string[])=>string} t
 * @param {import('./contract.mjs').GateAt} at
 */
const workTabsOf=(t,at)=>`<nav class="work-tabs" id="work-tabs" aria-label="${escape(t('workTabsName'))}"><a class="work-tab" href="${escape(frameOf(at))}" target="_top" aria-current="page">${escape(t('workTabPlan'))}</a>`
 +`<a class="work-tab" href="${escape(frameOf(at).replace(/\/plan$/,'/work/kanban'))}" target="_top">${escape(t('workTabKanban'))}</a></nav>`;
export function boardPage(at,board,card,settings) {
 const t=wordsOf();
 const name=board.name;
 const role=board.role?t('yourRole',t(roleWords[board.role])):t(at.role===visitor?'publicReadOnly':'notOnBoard');
 return page(at,name,`<main class="board${settings.colourBlind?' colour-blind':''}" id="board" data-board="${escape(board.id)}"${card?` data-card="${escape(card)}"`:''} data-person="${escape(at.person)}" data-role="${escape(board.role??'')}" data-member="${board.member}" data-ai-acts="${settings.aiActs!==false}" data-frame="${escape(frameOf(at))}"`
  +` data-visibility="${escape(board.visibility)}" data-visitor="${at.role===visitor}" data-closed="${board.closed}" data-photos="${at.photos===true}"${at.docs?` data-docs="${escape(at.docs)}"`:''} data-receiving="${Boolean(at.receiving)}"${at.map?` data-map="${escape(JSON.stringify(at.map))}"`:''}>${at.role===visitor?'':`<a class="back" href="./">${escape(t('allBoards'))}</a>`}<header class="board-head">`
  // The Work page's two tabs (#3702, design-reference-layout: Work › Plan): inside gtmworks's Work page the board's head is
  // the page's one head row, so it starts with Plan and Kanban, as gtmworks's own head does; they show there alone (work-look.css).
  +workTabsOf(t,at)
  +`<h1 id="board-name"><bdi>${escape(name)}</bdi></h1><p class="role" id="your-role">${escape(role)}</p><div class="board-tools" id="board-tools"></div>`
  +`<p class="live" id="live" data-live="${at.role===visitor?'off':'opening'}" data-open="${escape(t('live'))}" data-reconnecting="${escape(t('liveReconnecting'))}" data-closed="${escape(t('liveClosed'))}" aria-live="polite"></p></header>`
  +`<div class="canvas" id="canvas" aria-busy="true"></div></main>`,!board.closed&&(board.role==='admin'||board.role==='member'),'start',settings.shortcuts);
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
 const t=wordsOf();
 const locale='en';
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
 return `<!doctype html><html lang="en" style="color-scheme:dark"><head><meta charset="utf-8">`
  +`<meta name="viewport" content="width=device-width, initial-scale=1"><base href="${escape(at.prefix)}/"><title>${escape(name)}</title>`
  +`<link rel="stylesheet" href="${assetsPath}/${sheetsOf({embed:true})}">`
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
 const t=wordsOf();
 const ask=board.asked?`<p class="asked" role="status">${escape(t('askedToJoin'))}</p>`
  // A closed board takes no request until it is reopened (#1381).
  :board.closed?`<p class="asked" role="status">${escape(t('closedNoRequests'))}</p>`
  :`<form method="post" action="b/${escape(board.id)}/ask"><button type="submit">${escape(t('askToJoin'))}</button></form>`;
 return page(at,t('privateBoard'),`<main class="home closed"><a class="back" href="./">${escape(t('allBoards'))}</a><h1>${escape(t('privateBoard'))}</h1>`
  +`<p>${escape(t('privateBoardSaid'))}</p>${ask}</main>`,undefined,'',shortcuts);
}
/** An address of the Plan board with nothing at it for this person: a board or a card deleted since, or an old link. @param {import('./contract.mjs').GateAt} at */
export function missingPage(at) {
 const t=wordsOf();
 return page(at,t('pageMissing'),`<main class="home closed"><h1>${escape(t('pageMissing'))}</h1><p>${escape(t('pageMissingSaid'))}</p>`
  +`<a class="button" href="./">${escape(t('allBoards'))}</a></main>`);
}
/**
 * An invite link opened by a Member of the Company: the board it leads to and the role it gives them, and a button
 * that joins. @param {import('./contract.mjs').GateAt} at @param {string} token @param {{board:string,name:string,role:keyof typeof roleWords,member:boolean,closed?:boolean}} invitation
 * @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function invitationPage(at,token,invitation,shortcuts=true) {
 const t=wordsOf();
 // A closed board takes no one by its link until it is reopened (#1381).
 const act=invitation.member?`<a class="button" href="b/${escape(invitation.board)}">${escape(t('openBoard',invitation.name))}</a>`
  :invitation.closed?'':`<form method="post" action="join/${escape(token)}"><button type="submit">${escape(t('joinBoard'))}</button></form>`;
 return page(at,invitation.name,`<main class="home closed"><a class="back" href="./">${escape(t('allBoards'))}</a><h1><bdi>${escape(invitation.name)}</bdi></h1>`
  +`<p>${escape(invitation.member?t('alreadyOnBoard'):invitation.closed?t('closedInvitation'):t('invitedAs',t(roleWords[invitation.role])))}</p>${act}</main>`,undefined,'',shortcuts);
}

/**
 * Bringing a board in from another product's export, for a Company Administrator (#1398, spec #1365 stories 99 to 101):
 * page/board-import.js reads the export, matches its people, imports it and draws its report.
 * @param {import('./contract.mjs').GateAt} at @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function importPage(at,shortcuts=true) {
 const t=wordsOf();
 return besideHome(at,'import',t('importBoard'),t('importBoard'),`<p>${escape(t('importSaid'))}</p><div id="import-body"></div>`,'board-import',shortcuts,writes(at.role),'import-page');
}
/**
 * The Company's Guests, for a Company Administrator (#1371): each one's name and the boards they are on with their role,
 * and Remove, which takes them off every board and ends their standing in the Company.
 * @param {import('./contract.mjs').GateAt} at @param {Array<{id:string,name:string,boards:Array<{id:string,name:string,role:keyof typeof roleWords}>}>} guests
 * @param {string} [said] what the last removal did @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function guestsPage(at,guests,said='',shortcuts=true) {
 const t=wordsOf();
 const row=(/** @type {(typeof guests)[number]} */ one)=>`<li data-guest="${escape(one.id)}"><bdi class="who">${escape(one.name)}</bdi>`
  +`<ul class="guest-boards" aria-label="${escape(t('guestBoardsOf',one.name))}">${one.boards.map(board=>`<li><a href="b/${escape(board.id)}"><bdi>${escape(board.name)}</bdi></a>`
  +` <span class="note">${escape(t(roleWords[board.role]))}</span></li>`).join('')||`<li class="note">${escape(t('guestOnNoBoard'))}</li>`}</ul>`
  +`<form method="post" action="guests/${escape(one.id)}/remove"><button type="submit" aria-label="${escape(t('removeGuestNamed',one.name))}">${escape(t('removeGuest'))}</button></form></li>`;
 // Single-board guests and Multi-board guests apart (#3704, Trello's Guests page): a Guest on two boards or more sees more
 // of the Company's work. A Guest on no board yet is a single-board one.
 const group=(/** @type {string} */ name,/** @type {typeof guests} */ some,/** @type {string} */ id)=>`<section class="guests-group" aria-labelledby="${id}"><h2 id="${id}">${escape(t(name,String(some.length)))}</h2>`
  +(some.length?`<ul class="guests">${some.map(row).join('')}</ul>`:`<p class="note">${escape(t('guestsGroupNone'))}</p>`)+'</section>';
 const rows=guests.length?`<div id="guests">${group('guestsSingleBoard',guests.filter(one=>one.boards.length<2),'guests-single')}${group('guestsMultiBoard',guests.filter(one=>one.boards.length>1),'guests-multi')}</div>`
  :`<p class="empty">${escape(t('noGuests'))}</p>`;
 return besideHome(at,'guests',t('guests'),t('guestsTitle'),`<p>${escape(t('guestsSaid'))}</p>${said?`<p class="said" role="status">${escape(said)}</p>`:''}${rows}`,'home',shortcuts);
}

