// The Numbers page (#35, design-reference: renderDashboard). Its figures (spend, leads, cost per lead, revenue) come only
// from the Company's connected apps: each names the app it was read from and its period, and a figure no connected app
// reports is unavailable, never estimated. The reference's own figures are demo data.
//
// The spend is the Meta Ads app's (#4198): the browser reads it from the Company's Engine once the page is drawn (ADR 0030,
// app/c/[slug]/numbers/spend.tsx, app/api/numbers/spend). No app is read for the others yet, so the tiles below hold them
// unavailable; what each could come from (the builder's list, #35):
// - Leads, revenue and sales: a sales source (Odoo, a CRM or the team's sheet).
// - Cost per lead: spend ÷ leads, only where both were read for the same period.
// - "Waiting for your approval" and "What the agents did this week" are gtmworks's own records (the approval queue
//   and the Company's log), not app figures, and are always real.

const periods = ['7', '30'];
export const parsePeriod = value => (periods.includes(value) ? value : '7');
const figureKeys = [['spend', 'numbersSpend'], ['leads', 'numbersLeads'], ['costPerLead', 'numbersCostPerLead'], ['revenue', 'numbersRevenue']];
const money = new Set(['spend', 'costPerLead', 'revenue']);

/**
 * The four tiles from the connected apps' readings for one period. A reading is one app's figures for a period:
 * {app:'Meta Ads', period:'7', spend?:number, leads?:number, revenue?:number, currency?:'EGP'}.
 * A tile's value is null when no connected app reports it for that period.
 */
export function numbersTiles(readings, period) {
 const current = (readings || []).filter(reading => reading && reading.period === period && typeof reading.app === 'string');
 const tiles = {};
 for (const name of ['spend', 'leads', 'revenue']) {
  const reported = current.filter(reading => Number.isFinite(reading[name]));
  // Amounts in two currencies are never added together (#4198).
  const mixed = money.has(name) && new Set(reported.map(reading => reading.currency)).size > 1;
  tiles[name] = { value: reported.length && !mixed ? reported.reduce((total, reading) => total + reading[name], 0) : null, sources: reported.map(reading => reading.app) };
 }
 // Cost per lead only from apps that report both spend and leads for the period.
 const both = current.filter(reading => Number.isFinite(reading.spend) && Number.isFinite(reading.leads));
 const spend = both.reduce((sumSpend, reading) => sumSpend + reading.spend, 0), leads = both.reduce((sumLeads, reading) => sumLeads + reading.leads, 0);
 tiles.costPerLead = { value: both.length && leads > 0 ? spend / leads : null, sources: both.map(reading => reading.app) };
 const currency = current.find(reading => typeof reading.currency === 'string')?.currency || null;
 return {
  connected: current.length > 0,
  tiles: figureKeys.map(([name, label]) => ({ name, label, value: tiles[name].value, sources: [...new Set(tiles[name].sources)], period, money: money.has(name), currency: money.has(name) ? currency : null })),
 };
}

/**
 * The readings of a Company's connected apps the page's own tiles draw: none yet, as the spend is read in the browser
 * (#4198). It is asked for one Company and one period ({company, period}).
 * @returns {Promise<{app:string, period:string, spend?:number, leads?:number, revenue?:number, currency?:string}[]>}
 */
export async function connectedApps() {
 return [];
}

/**
 * The page's four tiles, read through a source of app readings. The page passes none and gets the connected apps; a
 * test passes its own source, as the engine tests pass a fake Engine (tests/fake-hermes.mjs), so no test path exists
 * in the running app.
 * @param {{company:string, period:string, source?:typeof connectedApps}} request
 */
export async function readNumbers({ company, period, source = connectedApps }) {
 return numbersTiles(await source({ company, period }), period);
}

/** How many decimals a figure is written with: one for cost per lead, none for counts and money. */
export const figureDigits = name => (name === 'costPerLead' ? 1 : 0);

/** A number in English with a figure's decimals, as the tile writes it (and as its count passes it). */
export const formatNumber = (value, digits, locale) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);

/** The decimals an amount of spend is written with (#4198): none from 100 up; under it two, so 0.40 is never shown as 0. */
export const spendDigits = value => (value >= 100 || value === 0 ? 0 : 2);

/** A tile's value in English: whole numbers for counts and money, one decimal for cost per lead. */
export function formatFigure(tile, locale) {
 if (tile.value == null) return null;
 return formatNumber(tile.value, figureDigits(tile.name), locale);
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
