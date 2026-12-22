import { accountIcons, escape, page, wordsOf, writes } from './pages.mjs';

// A person's own pages in Trello's settings frame (#1395, #2362, #2582): their cards, their activity and Search, each a
// page of the frame's sidebar. Their profile and their settings are gtmworks's Settings (#3420), which the old addresses
// lead to (app.mjs, contract.mjs goneAddresses). The frame is `page()` of pages.mjs; the words are in messages/home.*.json
// (the frame, Cards, Activity) and messages/search.*.json (Search); public/page/me.js moves the focus and the frame and
// reads their cards and activity.

/** @typedef {'cards'|'activity'|'search'} MePage */
/** The account pages' sidebar (#2362), in Trello's order: each page's address, its icon and its word. */
const accountPages=[['activity','history','myActivity'],['cards','card','myCards'],['search','search','searchTitle']];
/**
 * One of a person's account pages (#2362), in Trello's settings frame: the Personal Settings sidebar with the page they
 * are on marked, the way back to the Company's boards, and the page itself. The frame collapses to the page alone, and on
 * a phone it opens that way. The words are in home.*.json; page/me.js moves the focus and the frame.
 * @param {import('./contract.mjs').GateAt} at @param {MePage} view @param {string} title @param {string} inner
 * @param {{colourBlind:boolean,shortcuts:boolean}} settings
 */
function accountPage(at,view,title,inner,settings) {
 const t=wordsOf();
 return page(at,title,`<div class="st-page"><div class="st-app" id="st-app">`
  +`<a class="st-skip visually-hidden" href="${view}#mine">${escape(t('skipToContent'))}</a>`
  +`<aside class="st-side" id="st-side"><h2 class="st-h">${escape(t('yourPages'))}</h2>`
  +`<nav class="st-nav" aria-label="${escape(t('yourPages'))}">`
  +accountPages.map(([name,icon,word])=>`<a href="${name}"${name===view?' aria-current="page"':''} id="nav-${name}">${accountIcons[icon]}<span>${escape(t(word))}</span></a>`).join('')
  +`</nav></aside>`
  +`<button type="button" class="st-collapse" id="st-collapse" aria-expanded="true" aria-controls="st-side" aria-label="${escape(t('collapseSidebar'))}" data-collapse="${escape(t('collapseSidebar'))}" data-expand="${escape(t('expandSidebar'))}">${accountIcons.chevLeft}</button>`
  +`<main class="st-main${settings.colourBlind?' colour-blind':''}" id="mine" data-page="${view}" tabindex="-1"><div class="st-in">${inner}</div></main>`
  +`<a class="st-close" href="./" aria-label="${escape(t('close'))}" title="${escape(t('close'))}">${accountIcons.close}</a>`
  +`</div></div>`,writes(at.role),'me',settings.shortcuts);
}
/**
 * A person's own pages (#1395, #2362, #2582): their cards (every open Plan card they are a member of, with its filters and
 * sorts), their activity (what they did across the boards they read) and Search. Their cards and activity are read from
 * the API and drawn by page/me.js. Drawn in the Trello settings frame, in colour-blind mode when the person turned it on.
 * @param {import('./contract.mjs').GateAt} at @param {MePage} which @param {{colourBlind:boolean,shortcuts:boolean}} settings
 * @param {{q?:string}} [more] the words searched, for Search
 */
export function mePage(at,which,settings,more={}) {
 const t=wordsOf();
 const title=t(accountPages.find(([name])=>name===which)?.[2]??'myCards');
 const inner=which==='search'?searchBody(at,more.q??'')
  :`<h1 class="st-title">${escape(title)}</h1>${which==='cards'?`<p class="st-lede">${escape(t('cardsSaid'))}</p>`:''}<div id="mine-body" aria-busy="true"><p class="empty">…</p></div>`;
 return accountPage(at,which,title,inner,settings);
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
 * colour-blind mode when the person turned it on. Since #2582 it is a page of the settings frame (mePage), its box and its
 * filters in the frame's narrow-filter layout (account.css), the box and the ids page/search.js and page/saved-searches.js
 * read unchanged. @param {import('./contract.mjs').GateAt} at @param {string} q
 */
function searchBody(at,q) {
 const t=wordsOf();
 const choice=(/** @type {string} */ name,/** @type {string} */ label,/** @type {Array<[string,string]>} */ options)=>`<span class="search-choice"><label for="search-${name}">${escape(t(label))}</label> <select id="search-${name}" name="${name}">`
  +options.map(([value,word])=>`<option value="${value}">${escape(t(word))}</option>`).join('')+'</select></span>';
 const box=(/** @type {string} */ name,/** @type {string} */ label,checked=false)=>`<label class="search-choice"><input type="checkbox" id="search-${name}" name="${name}" value="1"${checked?' checked':''}> ${escape(t(label))}</label>`;
 return `<div class="search-page" id="search-page"><h1 class="st-title">${escape(t('searchTitle'))}</h1>`
  +`<form class="search-form" id="search-form" role="search" method="get" action="search"><div class="search-row"><label class="visually-hidden" for="search-page-q">${escape(t('search'))}</label>`
  +`<input type="search" id="search-page-q" name="q" dir="auto" maxlength="500" autocomplete="off" value="${escape(q)}" placeholder="${escape(t('searchPagePlaceholder'))}">`
  +`<button type="submit" class="primary">${escape(t('search'))}</button>`
  // Saved searches (#1865): page/saved-searches.js shows the one that fits the search the page is on.
  +`<button type="button" id="search-save" hidden>${escape(t('savedSearchSave'))}</button><span class="note search-is-saved" id="search-is-saved" tabindex="-1" hidden>${escape(t('savedSearchIsSaved'))}</span></div>`
  +`<div class="search-filters">${choice('updated','searchByUpdated',[['','searchUpdatedAny'],['day','searchUpdatedDay'],['week','searchUpdatedWeek'],['month','searchUpdatedMonth'],['year','searchUpdatedYear']])}`
  // A board picked by its name, its recently opened ones first (#1866): page/search.js fills the choices it reads.
  +`<span class="search-choice search-board-choice"><label for="search-board">${escape(t('searchByBoard'))}</label> <input type="search" id="search-board-find" dir="auto" maxlength="200" autocomplete="off" placeholder="${escape(t('searchFindBoard'))}" aria-label="${escape(t('searchFindBoard'))}">`
  +` <select id="search-board" name="board"><option value="">${escape(t('searchFindBoard'))}</option></select></span>${choice('sort','searchSort',[['','searchSortEdited'],['created','searchSortCreated'],['due','searchSortDue']])}`
  +`<span class="search-boxes">${box('closed','searchClosed')}${box('starred','searchStarredOnly')}`
  // Descriptions are searched unless turned off: the box sends 1, and its hidden twin 0 when it is not checked.
  +`<input type="hidden" name="descriptions" value="0" id="search-descriptions-off">${box('descriptions','searchDescriptions',true)}</span>`
  +`<button type="button" id="search-clear">${escape(t('searchClearAll'))}</button></div><p class="note">${escape(t('searchCardsOnly'))}</p></form>`
  +`<section class="saved-searches" id="saved-searches" aria-labelledby="saved-searches-title" hidden><h2 id="saved-searches-title">${escape(t('savedSearches'))}</h2><ul id="saved-searches-list"></ul></section>`
  +`<p class="note" id="search-said" role="status" aria-live="polite"></p><div id="search-results" aria-busy="true"></div>`
  +`<details class="search-help" id="search-help"><summary>${escape(t('searchHelp'))}</summary><p class="note">${escape(t('searchHelpSaid'))}</p><dl>`
  +searchHelp.map(([shown,added,word])=>`<dt><button type="button" class="search-op" data-op="${escape(added)}" aria-label="${escape(t('searchOpUse',shown))}"><code dir="ltr">${escape(shown)}</code></button></dt><dd>${escape(t(word))}</dd>`).join('')
  +'</dl></details></div>';
}
