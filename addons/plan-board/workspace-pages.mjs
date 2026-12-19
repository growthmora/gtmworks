// The boards home's and the workspace's own states (#2458, spec #2350), drawn in the boards home's frame (pages.mjs
// homePage) as the reference's d/boards-home.html and d/workspace.html draw them: Home's feed (#home), Most popular
// templates with its category and dismiss and the full gallery (#templates, #template-category), the workspace's Export
// (#export) and Create Workspace (#create). Each is read from what the Plan board keeps (store/workspace.mjs).
import { builtInTemplates, templateCategories } from './store/templates.mjs';

/** @typedef {(name:string,...values:string[])=>string} Words */
/** @typedef {import('./db.mjs').Board & {templateCategory?:string|null,builtIn?:boolean}} Template */

export { templateCategories };
/** The ready templates every Company has (#3074), as tiles show them. @param {Words} t @returns {Template[]} */
const builtInsOf=t=>builtInTemplates.map(one=>/** @type {Template} */(/** @type {unknown} */({id:one.id,name:t(one.name),templateCategory:one.category,builtIn:true})));
/** A category's words in the catalogues. @param {string} category */
const categoryWordOf=category=>`templateCategory${category[0].toUpperCase()}${category.slice(1)}`;
const escape=(/** @type {string} */ text)=>text.replace(/[&<>"']/g,mark=>`&#${mark.charCodeAt(0)};`);

/**
 * One template's tile (#1383): opened to see it, made into a board from here by a Member who makes boards; its category
 * named, so the gallery's filter shows it (#2458). @param {Words} t @param {Template} one
 * @param {{makes:boolean,visibilityChoice:(name:string)=>string,prefix:string}} options `prefix` keeps each tile's ids apart
 */
function templateTile(t,one,{makes,visibilityChoice,prefix}) {
 const id=`${prefix}${escape(one.id)}`;
 // A built-in template (#3074) is no board of the Company's: it has no board to open, only one to make from it.
 const builtIn=Boolean(one.builtIn);
 return `<li class="tpl-tile" data-template="${escape(one.id)}" data-category="${escape(one.templateCategory??'')}">`
  +(builtIn?`<span class="bg"><span class="tag">${escape(t('templateBadge'))}</span></span>`:`<a class="bg" href="b/${escape(one.id)}" aria-label="${escape(t('openTemplate',one.name))}"><span class="tag">${escape(t('templateBadge'))}</span></a>`)
  +`<div class="bd">${builtIn?`<strong><bdi>${escape(one.name)}</bdi></strong><span class="note">${escape(t('builtInTemplateSaid'))}</span>`:`<a href="b/${escape(one.id)}"><strong><bdi>${escape(one.name)}</bdi></strong></a>`}`
  +(one.templateCategory?`<span class="tpl-cat">${escape(t(categoryWordOf(one.templateCategory)))}</span>`:'')
  +(makes?`<details><summary>${escape(t('useTemplate'))}</summary><form method="post" action="boards"><input type="hidden" name="template" value="${escape(one.id)}">`
   +`<label for="from-${id}-name">${escape(t('boardName'))}</label><input id="from-${id}-name" name="name" type="text" dir="auto" maxlength="200" required autocomplete="off" value="${escape(one.name)}">`
   +`<label for="from-${id}-visibility">${escape(t('visibility'))}</label>${visibilityChoice(`from-${id}-visibility`)}`
   +(builtIn?'':`<label class="toggle"><input type="checkbox" name="cards" value="1" checked> <span>${escape(t('keepCards'))}</span></label>`)
   +(builtIn?'':`<p class="note">${escape(t('fromTemplateSaid'))}</p>`)+`<button type="submit">${escape(t('copyBoardButton'))}</button></form></details>`:'')+'</div></li>';
}

/**
 * Home's Most popular templates (#2458), as the reference draws it above the boards: the Company's templates, a category
 * to choose (page/home.js shows that category's alone), the way to the full gallery, and its Close, which puts it away
 * for the person until they show it again from the gallery. None while they put it away, or when there are no templates.
 * @param {Words} t @param {Template[]} templates @param {{makes:boolean,visibilityChoice:(name:string)=>string,icon:(name:string)=>string,dismissed:boolean}} options
 */
export function popularTemplates(t,companys,{makes,visibilityChoice,icon,dismissed}) {
 // The Company's own first, then the ready ones every Company has (#3704, design-reference-layout: Home's Popular templates).
 const templates=[...companys,...builtInsOf(t)];
 if(dismissed||!templates.length) return '';
 const used=templateCategories.filter(category=>templates.some(one=>one.templateCategory===category));
 return `<section class="templates hm-sec" id="templates" aria-labelledby="templates-title"><div class="hm-sec-h">${icon('template')}<h2 id="templates-title" class="grow">${escape(t('popularTemplates'))}</h2>`
  +`<button type="button" class="ibtn" id="templates-dismiss" aria-label="${escape(t('dismissTemplates'))}">${icon('close')}</button></div>`
  +`<div class="hm-tpl-row"><label for="template-category-filter">${escape(t('templatesLede'))}</label><select id="template-category-filter"><option value="">${escape(t('chooseCategory'))}</option>`
  +used.map(category=>`<option value="${category}">${escape(t(categoryWordOf(category)))}</option>`).join('')+'</select></div>'
  +`<ul class="template-tiles tpl-grid">${templates.map(one=>templateTile(t,one,{makes,visibilityChoice,prefix:''})).join('')}</ul>`
  +`<a class="d-link" href="templates">${escape(t('browseTemplates'))}</a></section>`;
}

/**
 * The full gallery of templates (#2458), the reference's #templates: its categories to filter by, each a link the page
 * answers with that category's templates alone, and the templates; and, while the person put Home's Most popular
 * templates away, the way to show it again. @param {Words} t @param {Template[]} templates
 * @param {{category:string|null,makes:boolean,visibilityChoice:(name:string)=>string,icon:(name:string)=>string,dismissed:boolean,workspace?:string}} options
 */
export function templatesGallery(t,templates,{category,makes,visibilityChoice,icon,dismissed,workspace=''}) {
 // The built-in templates every Company has (#3074) first, then the Company's own (#3704, design-reference-layout:
 // Templates › Built into gtmworks, Made by the Company), each in the category chosen.
 const inCategory=(/** @type {Template[]} */ some)=>category?some.filter(one=>one.templateCategory===category):some;
 const builtIn=inCategory(builtInsOf(t)), own=inCategory(templates);
 const tiles=(/** @type {Template[]} */ some,/** @type {string} */ prefix)=>`<ul class="template-tiles tpl-grid">${some.map(one=>templateTile(t,one,{makes,visibilityChoice,prefix})).join('')}</ul>`;
 return `<section class="hm-sec templates-gallery" aria-labelledby="gallery-title"><div class="hm-sec-h">${icon('template')}<h1 id="gallery-title">${escape(t('featuredCategories'))}</h1></div>`
  +`<ul class="chips" aria-label="${escape(t('featuredCategories'))}">`+templateCategories.map(one=>`<li><a class="chip" href="templates${one===category?'':`?category=${one}`}" aria-pressed="${one===category}"`
   +` aria-current="${one===category?'true':'false'}">${escape(t(categoryWordOf(one)))}</a></li>`).join('')+'</ul>'
  +(dismissed?`<p class="note templates-hidden">${escape(t('templatesHiddenSaid'))} <button type="button" class="btn" id="templates-show">${escape(t('showTemplatesOnHome'))}</button></p>`:'')
  +(builtIn.length||own.length?(builtIn.length?`<section class="tpl-group" aria-labelledby="built-in-title"><div class="hm-sec-h"><h2 id="built-in-title">${escape(t('builtIntoGtmworks'))}</h2></div>${tiles(builtIn,'g-')}</section>`:'')
   +(own.length?`<section class="tpl-group" aria-labelledby="own-templates-title"><div class="hm-sec-h"><h2 id="own-templates-title">${escape(t('madeByCompany',workspace||t('workspaceWord')))}</h2></div>${tiles(own,'g-')}</section>`:'')
   :`<p class="empty">${escape(t(category?'noTemplatesInCategory':'noTemplates'))}</p>`)+'</section>';
}

/**
 * Home's feed (#2458), the reference's #home: Up next, the cards due next the person reads (theirs or watched first),
 * each with its board and list and its due date, written in the person's time by page/home.js; the boards they viewed
 * lately beside it; and, with nothing due, the reference's empty state.
 * @param {Words} t @param {Awaited<ReturnType<ReturnType<typeof import('./store/workspace.mjs').workspaceStore>['upNext']>>} upNext
 * @param {Array<Pick<import('./db.mjs').Board,'id'|'name'|'background'>>} recent @param {{icon:(name:string)=>string,now?:Date}} options
 */
export function homeFeed(t,upNext,recent,{icon,now=new Date()}) {
 const day=24*60*60*1000;
 const dueText=(/** @type {string} */ due)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(due));
 const state=(/** @type {string} */ due)=>{ const left=new Date(due).getTime()-now.getTime(); return left<0?' over':left<day?' soon':''; };
 const where=(/** @type {(typeof upNext)[number]} */ card)=>`${card.board.name}: ${card.list.name}`;
 const cards=upNext.length?`<ul class="hm-upnext">${upNext.map(card=>`<li><a href="c/${escape(card.id)}"><span class="od-field"><bdi>${escape(card.name)}</bdi>`
   +`<span class="where"><bdi>${escape(where(card))}</bdi></span></span><span class="due-pill${state(card.due)}">${icon('clock')}<time datetime="${escape(card.due)}" data-local="date">${escape(dueText(card.due))}</time></span></a></li>`).join('')}</ul>`
  :`<div class="hm-feed-empty"><strong>${escape(t('homeEmptyTitle'))}</strong><p>${escape(t('homeEmptySaid'))}</p></div>`;
 const viewed=recent.length?`<ul class="hm-recent">${recent.map(board=>{
   const ground=board.background, image=ground&&'image' in ground?`api/files/${ground.image}`:ground&&'photo' in ground?ground.photo.thumb:null;
   const colour=ground&&'colour' in ground?ground.colour:null;
   return `<li><a href="b/${escape(board.id)}"><span class="sw"${colour?` data-ground="${escape(colour)}"`:''}${image?` style="background-image:url('${escape(image)}')"`:''} aria-hidden="true"></span><bdi>${escape(board.name)}</bdi></a></li>`;
  }).join('')}</ul>`:`<p class="empty">${escape(t('noRecentBoards'))}</p>`;
 return `<h1 class="visually-hidden">${escape(t('homeTab'))}</h1><div class="hm-feed"><section aria-labelledby="up-next-title"><div class="hm-sec-h">${icon('clock')}<h2 id="up-next-title">${escape(t('upNext'))}</h2></div>${cards}</section>`
  +`<aside aria-labelledby="feed-recent-title"><div class="hm-sec-h"><h2 id="feed-recent-title">${escape(t('recentlyViewed'))}</h2></div>${viewed}`
  +`<div class="hm-sec-h"><h2>${escape(t('feedLinks'))}</h2></div><p><a class="btn btn-subtle" href="cards">${escape(t('myCards'))}</a></p></aside></div>`;
}

/**
 * The workspace's Export (#2458), the reference's #export, for a Company Administrator: every board of the Company they
 * read as CSV or JSON (page/home.js saves the file the API writes and lists it), and the exports made, the newest first,
 * with who made each and when. @param {Words} t @param {Array<{id:string,format:string,boards:number,madeAt:string,by:string}>} exports
 * @param {{icon:(name:string)=>string}} options
 */
export function workspaceExport(t,exports,{icon}) {
 return `<h1 class="st-title" tabindex="-1">${escape(t('exportWorkspace'))}</h1><p class="st-lede">${escape(t('exportWorkspaceSaid'))}</p>`
  +`<div class="od-row export-acts"><button type="button" class="btn btn-primary" id="export-csv" data-format="csv">${icon('download')}${escape(t('exportAsCsv'))}</button>`
  +`<button type="button" class="btn" id="export-json" data-format="json">${icon('download')}${escape(t('exportAsJson'))}</button></div>`
  // Include attachments (#3704, design-reference-layout: Export): the JSON comes as a ZIP archive with every attached file.
  +`<label class="toggle export-files"><input type="checkbox" id="export-attachments"> <span>${escape(t('exportAttachments'))}</span></label><p class="note" id="export-attachments-said">${escape(t('exportAttachmentsSaid'))}</p>`
  +`<section class="sset" aria-labelledby="exports-title"><h2 id="exports-title">${escape(t('exportsTitle'))}</h2>`
  +`<ul class="exports" id="exports">${exports.map(one=>exportRow(t,one,icon)).join('')}</ul><p class="empty" id="no-exports"${exports.length?' hidden':''}>${escape(t('noExports'))}</p></section>`;
}
/**
 * One export on the list: its format, how many boards it held, who made it and when (written in the person's time by
 * page/home.js). @param {Words} t @param {{format:string,boards:number,madeAt:string,by:string}} one @param {(name:string)=>string} icon
 */
function exportRow(t,one,icon) {
 return `<li class="od-row">${icon('download')}<span>${escape(t('exportRow',one.format.toUpperCase(),String(one.boards),one.by||t('someone')))}</span>`
  +` <time datetime="${escape(one.madeAt)}" data-local="datetime">${escape(one.madeAt.slice(0,16).replace('T',' '))}</time></li>`;
}

/**
 * Create Workspace (#2458), the reference's #create, for the install owner alone: a Workspace is a Company of gtmworks,
 * and gtmworks makes one on its server, with the install owner's command, never in the Plan board. The popover says how.
 * @param {Words} t @param {{icon:(name:string)=>string}} options
 */
export function createWorkspace(t,{icon}) {
 return `<button type="button" class="hm-create-ws" id="create-workspace" aria-haspopup="dialog" aria-expanded="false" aria-controls="create-workspace-pop">${icon('plus')}<span>${escape(t('createWorkspace'))}</span></button>`
  +`<div class="pop create-ws-pop" id="create-workspace-pop" role="dialog" aria-modal="false" aria-labelledby="create-workspace-title" hidden>`
  +`<header class="pop-h"><h2 id="create-workspace-title">${escape(t('createWorkspace'))}</h2><button type="button" class="ibtn" id="create-workspace-close" aria-label="${escape(t('close'))}">${icon('close')}</button></header>`
  +`<div class="pop-body"><p>${escape(t('createWorkspaceSaid'))}</p><pre class="ws-command" dir="ltr"><code>gtmworks company add --name "${escape(t('createWorkspaceName'))}"</code></pre>`
  +`<p class="note">${escape(t('createWorkspaceLink'))}</p></div></div>`;
}
