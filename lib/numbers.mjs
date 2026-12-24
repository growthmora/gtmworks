// The Numbers page (#35, design-reference: renderDashboard). Its figures come only from the Company's connected apps: each
// names the app it was read from and its period, and a figure no connected app reports is unavailable, never estimated.
//
// The spend is the Meta Ads app's (#4198), the leads, sales and revenue the Odoo app's (#4199). The browser reads each from
// the Company's Engine once the page is drawn (ADR 0030, app/c/[slug]/numbers/tiles.tsx), apart, so one app that fails
// leaves the other's figures on the page. What a sale and a lead cost is worked out from the two (`costEach` below).
// "Waiting for your approval" and "What the agents did this week" are gtmworks's own records, not app figures.

const periods = ['7', '30'];
export const parsePeriod = value => (periods.includes(value) ? value : '7');

/**
 * What one sale or one lead cost in a period (#4199): the spend over how many there were. It is worked out only from two
 * whole readings of the same days, and only when the spend is in one currency, which for a sale is the orders' own too.
 * Otherwise `why` says what is missing: a reading (`unread`), a sale or a lead (`none`), or one currency (`currencies`).
 * @param {import('./engine/ad-spend.mjs').SpendPeriod|null|undefined} spend
 * @param {{since:string,until:string,state:'read'|'unread',at?:number,count?:number,revenue?:{currency:string,value:string}[]}|null|undefined} counted
 * @returns {{currency:string,value:number,at:number}|{why:'unread'|'none'|'currencies'}}
 */
export function costEach(spend, counted) {
 if (spend?.state !== 'read' || counted?.state !== 'read' || spend.since !== counted.since || spend.until !== counted.until) return { why: 'unread' };
 if (!counted.count) return { why: 'none' };
 const [spent, ...others] = spend.spend;
 if (!spent || others.length || counted.revenue && (counted.revenue.length !== 1 || counted.revenue[0].currency !== spent.currency)) return { why: 'currencies' };
 return { currency: spent.currency, value: Number(spent.value) / counted.count, at: Math.min(spend.at, counted.at ?? spend.at) };
}

/** A number in English with this many decimals, as the tile writes it (and as its count passes it). */
export const formatNumber = (value, digits, locale) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);

/** The decimals an amount of money is written with (#4198): none from 100 up; under it its currency's own, two for most, none
 * for the yen and three for the Kuwaiti dinar, and two at least under 1, so 0.40 is never shown as 0.
 * @param {number} value @param {string} [currency] */
export function moneyDigits(value, currency) {
 const size = Math.abs(value);
 if (size >= 100 || size === 0) return 0;
 let own = 2;
 try { if (currency) own = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { /* Not a currency's code: two. */ }
 return size < 1 ? Math.max(own, 2) : own;
}

/** The top of a chart's scale (#4201): the first of 2, 4, 6, 8 or 10 times a power of ten that holds its highest value, so half of it is a round number too. */
export function niceTop(most) {
 if (most <= 2) return 2;
 const step = 10 ** Math.ceil(Math.log10(most) - 1);
 return Math.max(2, Math.ceil(most / step / 2) * 2 * step);
}

/**
 * Where a figure's count stands `elapsed` ms after it started (#134; design-reference: countUp): 650ms from `from` to
 * `to` on the curve 1 - (1 - p)^3, which slows at the end; from 650ms on it is exactly `to`.
 */
const countDuration = 650;
export function countAt(from, to, elapsed) {
 const progress = Math.min(1, Math.max(0, elapsed / countDuration));
 return progress >= 1 ? to : from + (to - from) * (1 - Math.pow(1 - progress, 3));
}

/** The start of "this week" for the agents' feed: the last seven days up to now. */
export const feedSince = (now = Date.now()) => new Date(now - 7 * 86400000).toISOString();

// How many Tasks an Agent finished and how many it stopped on in the last `days` (#3369), from the same board read and
// archived finished Tasks the Agents' week uses: a Task is finished when the Engine completed it in the period, and
// stopped when the Engine stopped it then (a question it waits with, or its stop after repeated failures), dated by its
// stop and never by its making. A stopped Task whose stop that read did not carry leaves the count unknown (null), never
// a zero it does not know; a Task with no Agent is none of them, and a Task on two boards with one id is each board's own.
/**
 * @param {{id:string,column:string,symbol:{kind:string}|null,agent:{id:string,name:string}|null,completedAt?:number|null,stoppedAt?:number|null,board?:{slug:string,name:string}}[]} cards
 * @param {{id:string,column:string,symbol:{kind:string}|null,agent:{id:string,name:string}|null,completedAt?:number|null,stoppedAt?:number|null,board?:{slug:string,name:string}}[]} [archivedDone]
 * @param {number} days
 * @param {number} [now] milliseconds
 * @returns {{finished:number,stopped:number|null}}
 */
export function agentCounts(cards, archivedDone, days, now = Date.now()) {
 const since = Math.floor(now / 1000) - days * 86400;
 let finished = 0, stopped = 0, stopsKnown = true;
 const seen = new Set();
 for (const card of [...cards, ...(archivedDone ?? [])]) {
  if (!card.agent) continue;
  const key = `${card.board?.slug ?? ''}:${card.id}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const done = card.column === 'done' && typeof card.completedAt === 'number';
  if (done) { if (card.completedAt >= since) finished += 1; continue; }
  const kind = card.symbol?.kind === 'failed' || card.symbol?.kind === 'question';
  if (!kind) continue;
  if (typeof card.stoppedAt !== 'number') { stopsKnown = false; continue; }
  if (card.stoppedAt >= since) stopped += 1;
 }
 return { finished, stopped: stopsKnown ? stopped : null };
}

/**
 * One line of the agents' week: a Task finished or stopped on, or a Routine that ran (`runs` times, its newest `at`,
 * `failed` when that run failed, `capped` when the Engine's history held more than were read, so `runs` is a lower
 * bound).
 * @typedef {{id:string,title:string,agent:{id:string,name:string},kind:'finished'|'failed'|'asks'|'routine',at:number,board:string|null,runs?:number,failed?:boolean,capped?:boolean}} WeekLine
 */
// "What the agents did this week" from the Company's Engine board (#3284, ADR 0033): the Tasks an Agent finished in the
// last seven days (`finished`, by the Engine's completed_at), and those it stopped on and that wait now, the Engine's stop
// after repeated failures (`failed`) or a question (`asks`), dated by when the Engine stopped them (its latest `gave_up`,
// `blocked` or `crashed` event, or its latest Run's end: `stoppedAt`), never by their warning or their making, which an old
// stop made today would read. A stop whose time that read did not carry is left out, never dated by its making: the next
// read asks again. The Tasks the Engine finished this week and a person has since archived come beside the
// live board's (`archivedDone`, lib/company-board.mjs): the week keeps them. Newest first, each with its Agent and when
// (epoch seconds, as the Engine counts), and the board it is on when the read names one (#3338): two boards may hold
// Cards with one id, and each line opens its own. gtmworks keeps none of it: the browser works it out from its board read.
/**
 * @param {{id:string,title:string,column:string,symbol:{kind:string}|null,agent:{id:string,name:string}|null,createdAt?:number|null,completedAt?:number|null,stoppedAt?:number|null,board?:{slug:string,name:string}}[]} cards
 * @param {number} [now] milliseconds
 * @param {{agent:{id:string,name:string},routines:{id:string,name:string,runs:{at:number}[],failed:boolean,capped?:boolean}[]}[]} [routines]
 * @returns {WeekLine[]}
 */
export function agentsWeek(cards, now = Date.now(), routines = []) {
 const since = Math.floor(now / 1000) - 7 * 86400;
 /** @type {WeekLine[]} */
 const lines = [];
 // A Routine's runs this week (#3402): one line a Routine, by its newest run, from the Engine's run history of each
 // Agent's own profile (lib/engine/routines.mjs readRoutineWeek). A Routine run makes no Task, so the board has none of it.
 for (const { agent, routines: own } of routines) for (const routine of own) {
  const runs = routine.runs.filter(run => typeof run.at === 'number' && run.at >= since);
  if (!runs.length) continue;
  const at = Math.max(...runs.map(run => run.at));
  lines.push({ id: routine.id, title: routine.name, agent, kind: 'routine', at, board: null, runs: runs.length, failed: routine.failed === true, capped: routine.capped === true && runs.length === routine.runs.length });
 }
 for (const card of cards) {
  if (!card.agent) continue;
  const stopped = card.symbol?.kind === 'failed' ? 'failed' : card.symbol?.kind === 'question' ? 'asks' : null;
  const kind = card.column === 'done' && card.completedAt != null ? 'finished' : stopped;
  // A stopped Card whose stop the Engine could not say is unread in this answer, not dated by when it was made.
  const at = kind === 'finished' ? card.completedAt : card.stoppedAt;
  if (kind && typeof at === 'number' && at >= since) lines.push({ id: card.id, title: card.title, agent: card.agent, kind, at, board: typeof card.board?.slug === 'string' ? card.board.slug : null });
 }
 return lines.sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
}
