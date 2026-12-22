import { escape, page, wordsOf } from './pages.mjs';
import { reportsAtOnce } from './store/abuse-reports.mjs';

// The Company's report queue (#2450, spec #2350): what people reported from a board's ⋯ menu, for the Company's
// Administrators alone (app.mjs answers anyone else with the missing page), beside the Guests page and the import on the
// boards home, so the Plan board's own administration is in one place. Kept inside gtmworks and never mailed (Omar,
// 2026-12-11). Each report says who sent it, when, its reason, its words and the board (and card) it is about, linked;
// an open one is marked handled with one press (a form, no script), and a handled one says who marked it and when.
/** The words each reason is said by (store/abuse-reports.mjs abuseReasons). */
const reasonWords=Object.freeze({spam:'reportReasonSpam',harassment:'reportReasonHarassment',inappropriate:'reportReasonInappropriate',private:'reportReasonPrivate',other:'reportReasonOther'});

/**
 * The queue page. @param {import('./contract.mjs').GateAt} at
 * @param {{reports:import('./store/abuse-reports.mjs').AbuseReport[],before?:string|null}} read
 * the list's page and the cursor it was read after, when it is one after the first, which then links back to the first
 * @param {string} [said] what the last press did @param {boolean} [shortcuts] whether the person's keyboard shortcuts are on (#1841)
 */
export function abuseReportsPage(at,{reports,before=null},said='',shortcuts=true) {
 const later=Boolean(before);
 /** The page after the cursor given (null for the first). @param {string|null} reportsAfter */
 const pageAt=reportsAfter=>{
  const asked=new URLSearchParams();
  if(reportsAfter) asked.set('before',reportsAfter);
  return `abuse-reports${asked.size?`?${asked}`:''}`;
 };
 const t=wordsOf();
 const when=(/** @type {string} */ iso)=>new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short'}).format(new Date(iso));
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
  +`${reports.length===reportsAtOnce?`<p><a id="abuse-reports-older" href="${escape(pageAt(reports[reports.length-1].id))}">${escape(t('reportsOlder'))}</a></p>`:''}`
  +`${later?`<p><a id="abuse-reports-first" href="${escape(pageAt(null))}">${escape(t('reportsFirst'))}</a></p>`:''}`
  +`</main>`,undefined,'',shortcuts);
}

