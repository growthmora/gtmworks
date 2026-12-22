import { dayAfter } from '../studio/posts.mjs';

// The Company's figures, read from its days (lab): sums, days and channels of a period beside the one before it, and what
// they say in a line. A figure nobody gave is null all the way to the screen, never a zero.

/** @typedef {{day:string,channel:string,spend?:number,leads?:number,sales?:number,revenue?:number,reach?:number,clicks?:number}} Row */
/** @typedef {'spend'|'leads'|'sales'|'revenue'|'reach'|'clicks'} Given */
/** @typedef {Given|'costPerLead'|'return'} Measure */
/** @typedef {{from:string,to:string,days:number,was:{from:string,to:string}}} Window */
export const given = /** @type {const} */ (['spend', 'leads', 'sales', 'revenue', 'reach', 'clicks']);
export const measures = /** @type {const} */ (['leads', 'costPerLead', 'spend', 'revenue']);
export const isMoney = (/** @type {string} */ measure) => ['spend', 'revenue', 'costPerLead'].includes(measure);
/** Whether more of a measure is better: 1, worse: -1, or neither: 0. @type {Record<Measure,1|0|-1>} */
export const better = { leads: 1, sales: 1, revenue: 1, reach: 1, clicks: 1, return: 1, costPerLead: -1, spend: 0 };

/** The last `days` whole days, and the same number before them: today is in once it has a figure. @param {Row[]} rows @param {string} today @param {number} days @returns {Window} */
export function windowOf(rows, today, days) {
 const to = rows.some(row => row.day === today) ? today : dayAfter(today, -1), from = dayAfter(to, 1 - days);
 return { from, to, days, was: { from: dayAfter(from, -days), to: dayAfter(from, -1) } };
}
const inside = (/** @type {Row[]} */ rows, /** @type {{from:string,to:string}} */ { from, to }) => rows.filter(row => row.day >= from && row.day <= to);
const sum = (/** @type {Row[]} */ rows, /** @type {Given} */ name) => { let total = 0, told = false; for (const row of rows) if (typeof row[name] === 'number') { total += /** @type {number} */ (row[name]); told = true; } return told ? total : null; };
/** One measure of some rows. Cost per lead and return use only the rows that give both sides. @param {Row[]} rows @param {Measure} measure @returns {number|null} */
export function measureOf(rows, measure) {
 if (measure === 'costPerLead') { const both = rows.filter(row => row.spend !== undefined && row.leads !== undefined), leads = sum(both, 'leads'); return leads ? /** @type {number} */ (sum(both, 'spend')) / leads : null; }
 if (measure === 'return') { const both = rows.filter(row => row.spend !== undefined && row.revenue !== undefined), spend = sum(both, 'spend'); return spend ? /** @type {number} */ (sum(both, 'revenue')) / spend : null; }
 return sum(rows, measure);
}
/** A measure of a period, the period before it, and the change as a share. @param {Row[]} rows @param {Window} window @param {Measure} measure */
export function figure(rows, window, measure) {
 const value = measureOf(inside(rows, window), measure), was = measureOf(inside(rows, window.was), measure);
 return { value, was, change: value !== null && was ? (value - was) / was : null };
}
/** A measure day by day, a day nobody gave null. @param {Row[]} rows @param {{from:string,to:string}} window @param {Measure} measure */
export function daily(rows, { from, to }, measure) {
 /** @type {Map<string,Row[]>} */ const days = new Map(); for (const row of rows) { const held = days.get(row.day); if (held) held.push(row); else days.set(row.day, [row]); }
 const out = []; for (let day = from; day <= to; day = dayAfter(day, 1)) out.push({ day, value: measureOf(days.get(day) ?? [], measure) });
 return out;
}
/** Each channel's figures in a period, the most leads first. @param {Row[]} rows @param {Window} window */
export function byChannel(rows, window) {
 const now = inside(rows, window), before = inside(rows, window.was);
 return [...new Set(now.map(row => row.channel))].map(channel => {
  const its = now.filter(row => row.channel === channel), was = before.filter(row => row.channel === channel);
  const of = (/** @type {Measure} */ measure) => measureOf(its, measure);
  return { channel, spend: of('spend'), leads: of('leads'), sales: of('sales'), revenue: of('revenue'), reach: of('reach'), costPerLead: of('costPerLead'), return: of('return'), wasLeads: measureOf(was, 'leads'), wasCost: measureOf(was, 'costPerLead') };
 }).sort((a, b) => (b.leads ?? -1) - (a.leads ?? -1) || (b.spend ?? -1) - (a.spend ?? -1) || a.channel.localeCompare(b.channel));
}
const monthEnd = (/** @type {string} */ day) => dayAfter(`${day.slice(0, 7)}-28`, 7).slice(0, 8) + '01';
/**
 * A month's goals as they stand: what is there, what it comes to at this pace, and where it should be by the last day told.
 * @param {Row[]} rows @param {Record<string,number>} goals @param {string} today
 */
export function goalsNow(rows, goals, today) {
 const first = `${today.slice(0, 7)}-01`, last = dayAfter(monthEnd(today), -1), length = Number(last.slice(8)), its = inside(rows, { from: first, to: today });
 const through = Math.max(0, ...its.map(row => Number(row.day.slice(8))));
 return /** @type {const} */ (['leads', 'sales', 'revenue', 'spend']).flatMap(name => {
  const goal = goals[name]; if (!goal) return [];
  const value = sum(its, name) ?? 0, due = through / length;
  return [{ name, goal, value, share: value / goal, due, pace: through ? value / due : null }];
 });
}
/**
 * What the figures say, the most useful first: each a line of the catalogue with its values, at most `most` of them. Only what
 * the numbers bear is said: a share of a few leads or a change of a few percent is left out.
 * @param {Row[]} rows @param {Window} window @param {Record<string,number>} goals @param {string} today
 * @returns {{key:string,values:(string|number)[],tone:'good'|'bad'|'plain',channel?:string}[]}
 */
export function saysOf(rows, window, goals, today, most = 4) {
 const out = [], leads = figure(rows, window, 'leads'), cost = figure(rows, window, 'costPerLead'), spend = figure(rows, window, 'spend');
 const channels = byChannel(rows, window), paid = channels.filter(one => one.costPerLead !== null && (one.leads ?? 0) >= 5);
 const enough = (leads.value ?? 0) >= 10 && (leads.was ?? 0) >= 10;
 if (enough && cost.change !== null && Math.abs(cost.change) >= .08) out.push({ key: cost.change < 0 ? 'costDown' : 'costUp', values: [money(cost.value), percent(cost.change)], tone: /** @type {const} */ (cost.change < 0 ? 'good' : 'bad') });
 else if (enough && leads.change !== null && Math.abs(leads.change) >= .08) out.push({ key: leads.change > 0 ? 'leadsUp' : 'leadsDown', values: [leads.value ?? 0, percent(leads.change)], tone: /** @type {const} */ (leads.change > 0 ? 'good' : 'bad') });
 const all = { spend: spend.value ?? 0, leads: leads.value ?? 0 };
 const heavy = all.spend && all.leads >= 10 ? channels.filter(one => one.spend !== null && one.leads !== null).map(one => ({ one, spent: (one.spend ?? 0) / all.spend, brought: (one.leads ?? 0) / all.leads })).filter(({ spent, brought }) => spent >= .12 && brought <= spent * .6).sort((a, b) => b.spent - b.brought - (a.spent - a.brought))[0] : undefined;
 if (heavy) out.push({ key: 'heavy', values: [percent(heavy.spent), percent(heavy.brought)], tone: /** @type {const} */ ('bad'), channel: heavy.one.channel });
 if (paid.length >= 2) { const [cheap, ...rest] = [...paid].sort((a, b) => (a.costPerLead ?? 0) - (b.costPerLead ?? 0)), dear = rest[rest.length - 1]; if ((dear.costPerLead ?? 0) >= (cheap.costPerLead ?? 0) * 1.4) out.push({ key: 'cheapest', values: [money(cheap.costPerLead), ((dear.costPerLead ?? 0) / (cheap.costPerLead || 1)).toFixed(1)], tone: /** @type {const} */ ('good'), channel: cheap.channel }); }
 const goal = goalsNow(rows, goals, today).find(one => one.name !== 'spend' && one.pace !== null && one.due >= .2);
 if (goal && goal.pace !== null) { const off = goal.pace / goal.goal; out.push({ key: off >= 1 ? `goalOn_${goal.name}` : `goalShort_${goal.name}`, values: [goal.name === 'revenue' ? money(goal.pace) : Math.round(goal.pace), goal.name === 'revenue' ? money(goal.goal) : goal.goal], tone: /** @type {const} */ (off >= 1 ? 'good' : off >= .9 ? 'plain' : 'bad') }); }
 return out.slice(0, most);
}
/** A share as whole percents. @param {number} share */
const percent = share => Math.max(1, Math.round(Math.abs(share) * 100));
/** Money carries its mark through to whoever draws it. @param {number|null} value */
const money = value => `¤${value ?? 0}`;
