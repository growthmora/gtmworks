import { escape, homeIcons, visibilityWords, wordsOf } from './pages.mjs';

// The one Create board form (#4547): Trello's popover (#2360), its background, its name, the Company, who sees it and what
// it starts from. The boards home draws it in its page (pages.mjs homePage), beside its tile or in the page's middle; a
// board, and any other page with a Create menu, asks for it the first time it is opened there (app.mjs /create-board) and
// draws it over itself. public/page/create-board.js opens, answers and closes it wherever it is.
const gradients=Object.freeze(['dawn','ocean','meadow','dusk']);
const grounds=Object.freeze(['green','amber','red','violet','blue','sky','teal','rose','indigo','slate',...gradients]);
const groundWord=(/** @type {string} */ name)=>`${gradients.includes(name)?'gradient':'colour'}${name[0].toUpperCase()}${name.slice(1)}`;
/** Who sees a new board, as a choice. @param {(name:string,...values:string[])=>string} t @param {string} id */
export const visibilityChoiceOf=(t,id)=>`<select id="${id}" name="visibility">`
 +['company','private','public'].map(one=>`<option value="${one}">${escape(t(visibilityWords[/** @type {'company'} */(one)]))}</option>`).join('')+'</select>';
/**
 * The form, closed until it is asked for. Only for a person who makes boards (pages.mjs makesBoards).
 * @param {import('./contract.mjs').GateAt} at @param {Array<Pick<import('./db.mjs').Board,'id'|'name'>>} templates the Company's gallery
 */
export function createBoardForm(at,templates) {
 const t=wordsOf();
 // A board starts blank or from one of the gallery's templates, with its cards unless they are left out.
 const startFrom=templates.length?`<details class="start-template"><summary class="btn">${escape(t('startTemplateButton'))}</summary>`
  +`<label for="board-template">${escape(t('startFrom'))}</label><select id="board-template" name="template"><option value="">${escape(t('blankBoard'))}</option>`
  +templates.map(one=>`<option value="${escape(one.id)}">${escape(one.name)}</option>`).join('')+'</select>'
  +`<label class="toggle"><input type="checkbox" name="cards" value="1" checked> <span>${escape(t('keepCards'))}</span></label></details>`:'';
 return `<div class="pop create-pop" id="create-board" data-photos="${at.photos===true}" role="dialog" aria-modal="false" aria-labelledby="create-board-title" tabindex="-1" hidden>`
  +`<header class="pop-h"><h2 id="create-board-title">${escape(t('copyBoardButton'))}</h2><button type="button" class="ibtn" id="create-board-close" aria-label="${escape(t('close'))}">${homeIcons.close}</button></header>`
  +`<form class="pop-body make" method="post" action="boards"><div class="field"><span class="field-label">${escape(t('backgroundLabel'))}</span>`
  +`<div class="create-preview" id="create-preview" aria-hidden="true"></div><div class="bg-swatches" role="radiogroup" aria-label="${escape(t('backgroundLabel'))}">`
  +grounds.map(name=>`<label class="ground" data-ground="${name}" title="${escape(t(groundWord(name)))}"><input type="radio" name="background" value="${name}" aria-label="${escape(t(groundWord(name)))}"><span></span></label>`).join('')+'</div></div>'
  +`<div class="field"><label for="create-board-name">${escape(t('boardTitle'))}</label>`
  +`<input id="create-board-name" name="name" type="text" dir="auto" maxlength="200" required autocomplete="off"></div>`
  +`<div class="field"><label for="board-workspace">${escape(t('workspaceLabel'))}</label><select id="board-workspace" disabled><option>${escape(at.companyName||t('workspaceWord'))}</option></select></div>`
  +`<div class="field"><label for="board-visibility">${escape(t('visibility'))}</label>${visibilityChoiceOf(t,'board-visibility')}</div>`
  +startFrom+`<p class="error" id="create-board-said" role="alert" hidden></p><button type="submit" class="btn-primary btn-block">${escape(t('create'))}</button></form></div>`;
}
