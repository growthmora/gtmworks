import { accountIcons, escape, page, wordsOf, writes } from './pages.mjs';

// A person's own pages in Trello's settings frame (#1395, #2362, #2582, #2583, #2584): Profile and Visibility with its About
// form, their cards, their activity, their settings, Applications, AI Settings, Labs, Search, Help, Privacy, Account and
// Switch accounts, each a page of the
// Personal Settings sidebar. The frame is `page()` of pages.mjs; the words are in messages/home.*.json (the frame, Profile,
// Settings, Cards, Activity), messages/account.*.json (the About form, Help, Privacy, Account, Switch accounts,
// Applications, AI Settings, Labs) and
// messages/search.*.json (Search); public/page/me.js moves the focus and the frame, saves the About form, reads their cards
// and activity, and does Account's, Switch accounts' and Applications' calls to gtmworks's account routes.

/** @typedef {'profile'|'cards'|'activity'|'settings'|'apps'|'ai'|'labs'|'search'|'help'|'privacy'|'account'|'switch'} MePage */
/** The account pages' sidebar (#2362), in Trello's order: each page's address, its icon and its word. */
const accountPages=[['profile','user','profileTab'],['activity','history','myActivity'],['cards','card','myCards'],['settings','gear','settingsTab'],['apps','hexagon','appsTab'],['ai','sparkles','aiTab'],['labs','flask','labsTab'],['search','search','searchTitle'],['help','help','helpTab'],['privacy','lock','privacyTab'],['account','user','accountTab'],['switch','userPlus','switchTab']];
/** gtmworks's own place to ask for help (#2582): its /support, which sends the person to the project's tracker, so this folder names no repository. */
const supportHref='/support';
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
 * the name and Role gtmworks keeps, then the About form (#2582): the username and bio, gtmworks's own account facts on
 * public.people. page/me.js sends the form to gtmworks's account route (app/api/profile/route.ts), which holds the rules
 * and says which is broken; the form's three states are the field errors it shows and the profile error it falls back to.
 * @param {import('./contract.mjs').GateAt} at @param {{name?:string,username?:string|null,bio?:string|null}} person
 */
function profileBody(at,{name='',username=null,bio=null}) {
 const t=wordsOf(at.language);
 const role=t(companyRoleWords[/** @type {keyof typeof companyRoleWords} */(at.role)]??'companyRoleGuest');
 const field=(/** @type {string} */ id,/** @type {string} */ label,/** @type {string} */ control)=>`<div class="field prof-field"><label for="${id}">${label}</label>${control}`
  +`<p class="field-error" id="${id}-error" hidden>${accountIcons.warn}<span></span></p></div>`;
 return `<h1 class="visually-hidden">${escape(t('profileTab'))}</h1>`
  +`<section class="prof-banner" aria-label="${escape(t('profileTab'))}">${name?`<span class="face" aria-hidden="true">${escape(initialsOf(name))}</span>`:''}`
  +`<span class="who"><strong>${escape(name)}</strong><span>${username?`<bdi dir="ltr">@${escape(username)}</bdi>`:escape(role)}</span></span></section>`
  +`<p class="st-lede">${escape(t('profileSaid'))}</p>`
  +`<h2 class="prof-h">${escape(t('manageInfo'))}</h2><p>${escape(t('profileNote'))}</p>`
  +`<h2 class="prof-h">${escape(t('aboutYou'))}</h2><dl class="prof-list"><div><dt>${escape(t('profileName'))}</dt><dd>${escape(name)}</dd></div><div><dt>${escape(t('role'))}</dt><dd>${escape(role)}</dd></div></dl>`
  +`<form class="prof-form" id="profile-form" method="post" data-person="${escape(at.person)}" novalidate>`
  +field('profile-username',`${escape(t('profileUsername'))} <span class="req" aria-hidden="true">*</span>`,`<input id="profile-username" name="username" type="text" dir="ltr" maxlength="30" autocomplete="off" autocapitalize="none" spellcheck="false" aria-required="true" value="${escape(username??'')}" aria-describedby="profile-username-error">`)
  +field('profile-bio',escape(t('profileBio')),`<textarea id="profile-bio" name="bio" dir="auto" rows="4" placeholder="${escape(t('profileBioPlaceholder'))}" aria-describedby="profile-bio-error">${escape(bio??'')}</textarea>`)
  +`<p class="prof-error" id="profile-error" role="alert" hidden></p>`
  +`<div class="prof-actions"><button type="submit" class="st-btn st-btn-primary" id="profile-save">${escape(t('save'))}</button></div></form>`;
}
/**
 * Applications (#2584), as the reference's Applications draws it: what the person authorized, and under API tokens the Power-Up
 * admin portal. What they authorized are their Outside assistants (ADR 0051), which gtmworks keeps with its own consent and
 * Revoke: page/me.js reads them from gtmworks's route (/api/account/assistants) and draws a row for each, with Revoke, and a
 * second row each under API tokens, the one token that assistant holds, ended by the same Revoke. No token or consent is kept
 * here. The portal row opens the Power-Ups directory of the person's first board (`board`), or says there is none yet.
 * @param {import('./contract.mjs').GateAt} at @param {{board?:string|null}} more
 */
function appsBody(at,{board=null}) {
 const t=wordsOf(at.language);
 return `<h1 class="st-title">${escape(t('appsTab'))}</h1><p class="st-lede">${escape(t('appsAuthSaid'))}</p>`
  +`<div id="apps-list" class="apps-list" data-none="${escape(t('appsAuthNone'))}"><p class="empty" id="apps-loading">…</p></div>`
  +`<p class="prof-error" id="apps-error" role="alert" hidden></p>`
  +`<section class="set-sec" aria-labelledby="tokens-title"><h2 id="tokens-title">${escape(t('tokensTitle'))}</h2><p class="acc-said">${escape(t('tokensSaid'))}</p>`
  +`<div id="tokens-list" class="apps-list" data-none="${escape(t('tokensNone'))}"></div>`
  +`<div class="set-row"><span class="set-field"><span>${escape(t('devPortal'))}</span><span class="set-helper">${escape(t(board?'devPortalSaid':'devPortalNoBoard'))}</span></span>`
  +(board?`<a class="st-btn" id="apps-portal" href="b/${escape(board)}?power-ups">${escape(t('devPortal'))}${accountIcons.external}</a>`
   :`<button type="button" class="st-btn" id="apps-portal" disabled>${escape(t('devPortal'))}${accountIcons.external}</button>`)
  +`</div></section>`;
}
/**
 * AI Settings (#2584), as the reference's AI Settings draws it: one switch, "Use AI features", and what it does. Beside it the
 * Agent the person's @ list offers first, chosen from the Agents picked for them (`agents`, the ones the @ list offers).
 * Both are the person's own, kept on their own settings row (store/boards.mjs changeSettings) and read by the board's page
 * (the card's AI acts) and the Agents they may mention (store/agent.mjs agentsFor): they change what that person is offered,
 * and no one else. page/me.js saves each as it changes. @param {import('./contract.mjs').GateAt} at
 * @param {{aiActs?:boolean,aiAgent?:string|null}} settings @param {Array<{id:string,name:string}>} agents
 */
function aiBody(at,{aiActs=true,aiAgent=null},agents) {
 const t=wordsOf(at.language);
 const chosen=agents.some(agent=>agent.id===aiAgent)?aiAgent:'';
 return `<h1 class="st-title">${escape(t('aiTab'))}</h1><p class="st-lede">${escape(t('aiSaid'))}</p>`
  +`<div class="set-sec"><div class="set-row"><span class="set-field"><label for="ai-acts-setting">${escape(t('aiActs'))}</label><span class="set-helper" id="ai-acts-said">${escape(t('aiActsSaid'))}</span></span>`
  +`<input type="checkbox" class="st-toggle" id="ai-acts-setting" aria-describedby="ai-acts-said"${aiActs?' checked':''}></div>`
  +`<div class="set-row"><span class="set-field"><label for="ai-agent-setting">${escape(t('aiAgent'))}</label><span class="set-helper" id="ai-agent-said">${escape(t(agents.length?'aiAgentSaid':'aiAgentNone'))}</span></span>`
  +(agents.length?`<select id="ai-agent-setting" class="st-select" aria-describedby="ai-agent-said"><option value=""${chosen?'':' selected'}>${escape(t('aiAgentAny'))}</option>`
   +agents.map(agent=>`<option value="${escape(agent.id)}"${agent.id===chosen?' selected':''}>${escape(agent.name)}</option>`).join('')+'</select>':'')
  +`</div></div>`;
}
/**
 * Labs (#2584), as the reference's Labs draws it: the early features a person may try. A Plan board feature appears here
 * only once it is opt-in; none is today (a board's Power-Ups are its Admins' to turn on, and everything else is on for
 * everyone), so the page draws the reference's empty state. Making an existing feature opt-in is not Labs' call.
 * @param {import('./contract.mjs').GateAt} at
 */
function labsBody(at) {
 const t=wordsOf(at.language);
 return `<h1 class="st-title">${escape(t('labsTab'))}</h1><p class="st-lede">${escape(t('labsSaid'))}</p>`
  +`<div class="apps-empty" id="labs-empty">${accountIcons.emptyArt}<strong>${escape(t('labsNone'))}</strong></div>`;
}
/**
 * Privacy (#2582), as Trello draws it: two paragraphs on what the people in a person's Company see of them and what their
 * activity says, and the way back to Profile and Visibility. @param {import('./contract.mjs').GateAt} at
 */
function privacyBody(at) {
 const t=wordsOf(at.language);
 return `<h1 class="st-title">${escape(t('privacyTab'))}</h1><div class="set-sec"><p class="st-para">${escape(t('privacyOne'))}</p><p class="st-para">${escape(t('privacyTwo'))}</p>`
  +`<a class="st-link" id="privacy-back" href="profile">${escape(t('profileTab'))}</a></div>`;
}
/**
 * Account (#2583), as the reference's Manage account draws it: the person's face and name, their email, Change password and
 * Delete account behind a confirmation. All three are gtmworks's, never a copy here: the email is read from gtmworks's
 * account route (page/me.js), Change password opens gtmworks's own password setting (a person's password goes from their
 * browser straight to the auth service and never through a server of ours), and Delete account is sent to the account
 * route, which refuses a Company's last Administrator and says which. A Guest has no gtmworks settings to open, so no
 * Change password. @param {import('./contract.mjs').GateAt} at @param {{name?:string,username?:string|null}} person
 */
function accountBody(at,{name='',username=null}) {
 const t=wordsOf(at.language);
 const role=t(companyRoleWords[/** @type {keyof typeof companyRoleWords} */(at.role)]??'companyRoleGuest');
 const section=(/** @type {string} */ id,/** @type {string} */ title,/** @type {string} */ inner)=>`<section class="set-sec" aria-labelledby="${id}-title"><h2 id="${id}-title">${escape(title)}</h2>${inner}</section>`;
 return `<h1 class="st-title">${escape(t('accountTab'))}</h1>`
  +`<section class="prof-banner" aria-label="${escape(t('accountTab'))}">${name?`<span class="face" aria-hidden="true">${escape(initialsOf(name))}</span>`:''}`
  +`<span class="who"><strong>${escape(name)}</strong><span>${username?`<bdi dir="ltr">@${escape(username)}</bdi>`:escape(role)}</span></span></section>`
  +section('account-email',t('accountEmail'),`<p class="acc-email" id="account-email" dir="ltr">…</p><p class="prof-error" id="account-email-error" role="alert" hidden>${escape(t('accountEmailUnread'))}</p>`)
  +(at.role==='guest'?'':section('account-password',t('accountPassword'),`<p class="set-helper acc-said">${escape(t('changePasswordSaid'))}</p>`
   +`<a class="st-btn" id="account-password" href="${escape(settingsHref(at))}" target="_top">${escape(t('changePassword'))}</a>`))
  +section('account-delete',t('deleteAccount'),`<p class="acc-said">${escape(t('deleteAccountSaid'))}</p>`
   +`<button type="button" class="st-btn st-btn-danger" id="account-delete">${escape(t('deleteAccount'))}</button>`)
  +`<dialog class="acc-dialog" id="account-delete-dialog" aria-labelledby="account-delete-ask"><form method="dialog" id="account-delete-form">`
  +`<h2 id="account-delete-ask">${escape(t('deleteAccountAsk'))}</h2><p>${escape(t('deleteAccountSure'))}</p>`
  +`<p class="prof-error" id="account-delete-error" role="alert" hidden></p>`
  +`<div class="acc-actions"><button type="button" class="st-btn" id="account-delete-cancel">${escape(t('cancel'))}</button>`
  +`<button type="submit" class="st-btn st-btn-danger" id="account-delete-confirm">${escape(t('deleteAccount'))}</button></div></form></dialog>`;
}
/**
 * Switch accounts (#2583), as the reference's Switch accounts dialog draws it, as a page: who is signed in, the Companies
 * they belong to (each opens that Company's Plan board, the one they are on marked), Add another account, which signs this
 * browser out and opens gtmworks's sign-in, and Log out of all accounts, which ends every session of the person. The email
 * and the Companies are read from gtmworks's account route by page/me.js; the sign-outs are gtmworks's own sign-out route.
 * @param {import('./contract.mjs').GateAt} at @param {{name?:string}} person
 */
function switchBody(at,{name=''}) {
 const t=wordsOf(at.language);
 const button=(/** @type {string} */ id,/** @type {keyof typeof accountIcons} */ icon,/** @type {string} */ title,/** @type {string} */ said,/** @type {string} */ extra='')=>`<div class="sw-action"><button type="button" class="st-btn${extra}" id="${id}">${accountIcons[icon]}${escape(title)}</button><span class="set-helper">${escape(said)}</span></div>`;
 return `<h1 class="st-title">${escape(t('switchTab'))}</h1>`
  +`<section class="set-sec" aria-labelledby="switch-signed-title"><h2 id="switch-signed-title">${escape(t('switchSignedIn'))}</h2>`
  +`<div class="sw-me" id="switch-me">${name?`<span class="face" aria-hidden="true">${escape(initialsOf(name))}</span>`:''}`
  +`<span class="who"><span>${escape(name)}</span><span class="sub" id="switch-email" dir="ltr">…</span></span><span class="sw-check">${accountIcons.check}</span></div></section>`
  +`<section class="set-sec" aria-labelledby="switch-companies-title"><h2 id="switch-companies-title">${escape(t('switchCompanies'))}</h2>`
  +`<ul class="sw-companies" id="switch-companies" data-current="${escape(companySlugOf(at))}" data-none="${escape(t('switchCompaniesNone'))}"></ul></section>`
  +`<p class="prof-error" id="switch-error" role="alert" hidden>${escape(t('switchFailed'))}</p>`
  +`<div class="sw-actions">${button('switch-add','userPlus',t('switchAdd'),t('switchAddSaid'))}${button('switch-logout-all','logout',t('switchLogoutAll'),t('switchLogoutAllSaid'))}</div>`;
}
/** The Company's address under the gate (/c/<slug>/plan/addon): its slug. @param {import('./contract.mjs').GateAt} at */
const companySlugOf=at=>at.prefix.split('/')[2]??'';
/** gtmworks's own settings of a person's account, where their password is changed (its Settings overlay, Your account). @param {import('./contract.mjs').GateAt} at */
const settingsHref=at=>`/c/${companySlugOf(at)}/settings?section=account`;
/**
 * Help (#2582), as Trello's Help draws it: the getting-started guide in steps, and Contact support, which opens gtmworks's
 * own place to ask (`supportHref`) in a new tab. @param {import('./contract.mjs').GateAt} at
 */
function helpBody(at) {
 const t=wordsOf(at.language);
 const row=(/** @type {string} */ id,/** @type {keyof typeof accountIcons} */ icon,/** @type {string} */ title,/** @type {string} */ said,/** @type {string} */ action)=>`<div class="help-row" id="help-row-${id}"><span class="ico">${accountIcons[icon]}</span>`
  +`<span class="help-text"><span>${escape(title)}</span><span class="help-said">${escape(said)}</span></span>${action}</div>`;
 return `<h1 class="st-title">${escape(t('helpTab'))}</h1><p class="st-lede">${escape(t('helpSaid'))}</p>`
  +row('guide','rocket',t('helpGuideTitle'),t('helpGuideSaid'),`<a class="st-btn" id="help-guide-go" href="./">${escape(t('continue'))}</a>`)
  +row('shortcuts','keyboard',t('shortcutsTitle'),t('shortcutsSaid'),`<button type="button" class="st-btn" id="help-shortcuts" data-open-shortcuts>${escape(t('shortcutsTitle'))}</button>`)
  +row('support','feedback',t('helpSupport'),t('helpSupportSaid'),`<a class="st-btn" id="help-support" href="${escape(supportHref)}" target="_blank" rel="noopener noreferrer">${escape(t('helpSupport'))}</a>`);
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
 * A person's own pages (#1395, #2362, #2582): Profile and Visibility (with its About form), their cards (every open Plan
 * card they are a member of, with its filters and sorts), their activity (what they did across the boards they read), their
 * settings, Search, Help and Privacy. Their cards and activity are read from the API and drawn by page/me.js; their settings
 * save the colour-blind friendly mode for them alone. Drawn in the Trello settings frame, in colour-blind mode when the
 * person turned it on.
 * @param {import('./contract.mjs').GateAt} at @param {MePage} which
 * @param {{colourBlind:boolean,shortcuts:boolean,aiActs?:boolean,aiAgent?:string|null}} settings
 * @param {{name?:string,username?:string|null,bio?:string|null,q?:string,board?:string|null,agents?:Array<{id:string,name:string}>}} [more]
 * the person's name, username and bio, for Profile, Account and Switch accounts; the words searched, for Search; the board
 * Applications' Power-Up admin portal opens; the Agents picked for the person, for AI Settings
 */
export function mePage(at,which,settings,more={}) {
 const t=wordsOf(at.language);
 const title=t(accountPages.find(([name])=>name===which)?.[2]??'profileTab');
 const inner=which==='profile'?profileBody(at,more)
  :which==='settings'?settingsBody(at,settings)
  :which==='search'?searchBody(at,more.q??'')
  :which==='help'?helpBody(at)
  :which==='apps'?appsBody(at,more)
  :which==='ai'?aiBody(at,settings,more.agents??[])
  :which==='labs'?labsBody(at)
  :which==='privacy'?privacyBody(at)
  :which==='account'?accountBody(at,more)
  :which==='switch'?switchBody(at,more)
  :`<h1 class="st-title">${escape(title)}</h1>${which==='cards'?`<p class="st-lede">${escape(t('cardsSaid'))}</p>`:''}<div id="mine-body" aria-busy="${which==='cards'||which==='activity'}"><p class="empty">…</p></div>`;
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
 const t=wordsOf(at.language);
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
  +` <select id="search-board" name="board"><option value="">${escape(t('searchFindBoard'))}</option></select></span>${box('closed','searchClosed')}${box('starred','searchStarredOnly')}`
  // Descriptions are searched unless turned off: the box sends 1, and its hidden twin 0 when it is not checked.
  +`<input type="hidden" name="descriptions" value="0" id="search-descriptions-off">${box('descriptions','searchDescriptions',true)}`
  +`${choice('sort','searchSort',[['','searchSortEdited'],['created','searchSortCreated'],['due','searchSortDue']])}`
  +`<button type="button" id="search-clear">${escape(t('searchClearAll'))}</button></div><p class="note">${escape(t('searchCardsOnly'))}</p></form>`
  +`<section class="saved-searches" id="saved-searches" aria-labelledby="saved-searches-title" hidden><h2 id="saved-searches-title">${escape(t('savedSearches'))}</h2><ul id="saved-searches-list"></ul></section>`
  +`<p class="note" id="search-said" role="status" aria-live="polite"></p><div id="search-results" aria-busy="true"></div>`
  +`<details class="search-help" id="search-help"><summary>${escape(t('searchHelp'))}</summary><p class="note">${escape(t('searchHelpSaid'))}</p><dl>`
  +searchHelp.map(([shown,added,word])=>`<dt><button type="button" class="search-op" data-op="${escape(added)}" aria-label="${escape(t('searchOpUse',shown))}"><code dir="ltr">${escape(shown)}</code></button></dt><dd>${escape(t(word))}</dd>`).join('')
  +'</dl></details></div>';
}
