import { escape, page, wordsOf } from './pages.mjs';
import { reportsAtOnce } from './store/abuse-reports.mjs';
import { feedbackAtOnce } from './store/feedback.mjs';

// The Company's report queue (#2450, spec #2350): what people reported from a board's ⋯ menu, for the Company's
// Administrators alone (app.mjs answers anyone else with the missing page), beside the Guests page and the import on the
// boards home, so the Plan board's own administration is in one place. Kept inside gtmworks and never mailed (Omar,
// 2026-12-11). Each report says who sent it, when, its reason, its words and the board (and card) it is about, linked;
// an open one is marked handled with one press (a form, no script), and a handled one says who marked it and when.
// Beside the queue, the feedback board Admins sent from Automation (#2692, store/feedback.mjs): its words, its board,
// who sent it and when, newest first, paged on its own, so each list's older pages are read with the other where it was.
/** The words each reason is said by (store/abuse-reports.mjs abuseReasons). */
const reasonWords=Object.freeze({spam:'reportReasonSpam',harassment:'reportReasonHarassment',inappropriate:'reportReasonInappropriate',private:'reportReasonPrivate',other:'reportReasonOther'});

/**
 * The queue page, with the Automation feedback beside it (#2692). @param {import('./contract.mjs').GateAt} at
 * @param {{reports:import('./store/abuse-reports.mjs').AbuseReport[],feedback:import('./store/feedback.mjs').Feedback[],feedbackFailed?:boolean,before?:string|null,feedbackBefore?:string|null}} read
 * each list's page and the cursor it was read after, when it is one after the first, which then links back to the first
 * @param {string} [said] what the last press did @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function abuseReportsPage(at,{reports,feedback,feedbackFailed=false,before=null,feedbackBefore=null},said='',shortcuts=true) {
 const later=Boolean(before);
 /** The page with each list after the cursor given (null for its first page). @param {string|null} reportsAfter @param {string|null} feedbackAfter */
 const pageAt=(reportsAfter,feedbackAfter)=>{
  const asked=new URLSearchParams();
  if(reportsAfter) asked.set('before',reportsAfter);
  if(feedbackAfter) asked.set('feedback',feedbackAfter);
  return `abuse-reports${asked.size?`?${asked}`:''}`;
 };
 const t=wordsOf(at.language);
 const when=(/** @type {string} */ iso)=>new Intl.DateTimeFormat(at.language==='ar'?'ar-EG':'en',{dateStyle:'medium',timeStyle:'short'}).format(new Date(iso));
 const someone=(/** @type {{name:string|null}} */ person)=>person.name??t('reportSomeone');
 const row=(/** @type {import('./store/abuse-reports.mjs').AbuseReport} */ report)=>`<li class="abuse-report${report.handled?' handled':''}" data-report="${escape(report.id)}">`
  +`<p class="abuse-head"><strong class="abuse-reason">${escape(t(reasonWords[/** @type {keyof typeof reasonWords} */(report.reason)]??'reportReasonOther'))}</strong>`
  +` <span class="note">${escape(t('reportFrom',someone(report.person),when(report.at)))}</span></p>`
  +`<p class="abuse-text" dir="auto">${escape(report.text)}</p>`
  +`<p class="abuse-where">${report.board.name===null?`<span class="note">${escape(t('reportBoardGone'))}</span>`
   :`<a href="b/${escape(report.board.id)}"><bdi>${escape(report.board.name)}</bdi></a>`}`
  +`${report.card&&report.card.name!==null?` › <a href="c/${escape(report.card.id)}"><bdi>${escape(report.card.name)}</bdi></a>`:''}</p>`
  +(report.handled?`<p class="note abuse-handled">${escape(t('reportHandledBy',someone(report.handled.person),when(report.handled.at)))}</p>`
   :`<form method="post" action="abuse-reports/${escape(report.id)}/handled"><button type="submit" aria-label="${escape(t('reportMarkHandledNamed',t(reasonWords[/** @type {keyof typeof reasonWords} */(report.reason)]??'reportReasonOther'),someone(report.person)))}">${escape(t('reportMarkHandled'))}</button></form>`)
  +`</li>`;
 const open=reports.filter(report=>!report.handled).length;
 const list=reports.length?`<ul class="abuse-reports" id="abuse-reports">${reports.map(row).join('')}</ul>`:`<p class="empty" id="abuse-reports-none">${escape(t('reportsNone'))}</p>`;
 return page(at,t('reportsTitle'),`<main class="home guests-page abuse-reports-page"><a class="back" href="./">${escape(t('allBoards'))}</a><h1>${escape(t('reportsTitle'))}</h1>`
  +`<p>${escape(t('reportsSaid'))}</p><p class="note" id="abuse-reports-open">${escape(t('reportsOpen',String(open)))}</p>`
  +`${said?`<p class="said" role="status">${escape(said)}</p>`:''}${list}`
  // A full page has more after it: the next ones, read after its last (store/abuse-reports.mjs).
  +`${reports.length===reportsAtOnce?`<p><a id="abuse-reports-older" href="${escape(pageAt(reports[reports.length-1].id,feedbackBefore))}">${escape(t('reportsOlder'))}</a></p>`:''}`
  +`${later?`<p><a id="abuse-reports-first" href="${escape(pageAt(null,feedbackBefore))}">${escape(t('reportsFirst'))}</a></p>`:''}`
  +feedbackSection(t,when,someone,feedback,{failed:feedbackFailed,older:feedback.length===feedbackAtOnce?pageAt(before,feedback[feedback.length-1].id):null,first:feedbackBefore?pageAt(before,null):null})
  +`</main>`,undefined,'',null,shortcuts);
}

/**
 * The Automation feedback, newest first (#2692): each piece's words, who sent it and when, and the board it came from,
 * linked while it is there. @param {(name:string,...values:string[])=>string} t @param {(iso:string)=>string} when
 * @param {(person:{name:string|null})=>string} someone @param {import('./store/feedback.mjs').Feedback[]} feedback
 * @param {{failed:boolean,older:string|null,first:string|null}} links whether the read failed, the page of older pieces, and the first page from a later one
 */
function feedbackSection(t,when,someone,feedback,{failed,older,first}) {
 const row=(/** @type {import('./store/feedback.mjs').Feedback} */ piece)=>`<li class="automation-feedback" data-feedback="${escape(piece.id)}">`
  +`<p class="abuse-head"><span class="note">${escape(t('feedbackKeptFrom',someone(piece.person),when(piece.at)))}</span></p>`
  +`<p class="abuse-text" dir="auto">${escape(piece.text)}</p>`
  +`<p class="abuse-where">${piece.board.name===null?`<span class="note">${escape(t('feedbackKeptBoardGone'))}</span>`
   :`<a href="b/${escape(piece.board.id)}"><bdi>${escape(piece.board.name)}</bdi></a>`}</p></li>`;
 return `<section class="feedback-kept" id="feedback-kept" aria-labelledby="feedback-kept-title"><h2 id="feedback-kept-title">${escape(t('feedbackKeptTitle'))}</h2>`
  +`<p>${escape(t('feedbackKeptSaid'))}</p>`
  +(failed?`<p class="empty" id="feedback-kept-failed" role="alert">${escape(t('feedbackKeptFailed'))}</p>`
   :feedback.length?`<ul class="abuse-reports" id="feedback-kept-list">${feedback.map(row).join('')}</ul>`:`<p class="empty" id="feedback-kept-none">${escape(t('feedbackKeptNone'))}</p>`)
  +(older?`<p><a id="feedback-kept-older" href="${escape(older)}">${escape(t('feedbackKeptOlder'))}</a></p>`:'')
  +(first?`<p><a id="feedback-kept-first" href="${escape(first)}">${escape(t('feedbackKeptFirst'))}</a></p>`:'')
  +`</section>`;
}
