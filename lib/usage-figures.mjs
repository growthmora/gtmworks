// What the Usage page and an Agent's usage show of the Engine's counts (#347, #3369, #3996), from the rows managedUsage answers. Apart from
// lib/settings-sections.mjs, which every page loads.

// Token use and cost of one company in the period read (#347, #3369), from its rows of managedUsage: the tokens and
// sessions Hermes counted, the Engine's estimated and actual cost in dollars (null when any profile's cost is unknown),
// and how many profiles it could not be asked about.
export function usageTotals(rows, company) {
  const totals = { tokens: 0, sessions: 0, cost: 0, actual: 0, unknown: 0 };
  let costKnown = true, actualKnown = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    // A profile the Engine did not answer has null costs as well as null tokens: its share is unknown, never zero, so
    // the cost is read before the token guard can skip it (#3369).
    if (row.cost === null || row.cost === undefined) costKnown = false; else totals.cost += row.cost;
    if (row.actual === null || row.actual === undefined) actualKnown = false; else totals.actual += row.actual;
    if (row.input === null || row.output === null || row.sessions === null) { totals.unknown += 1; continue; }
    totals.tokens += row.input + row.output;
    totals.sessions += row.sessions;
  }
  return { ...totals, cost: costKnown ? totals.cost : null, actual: actualKnown ? totals.actual : null };
}

// The models one company's Agents ran on in the period (#32), each model's own counts and the Engine's estimated cost
// added across the profiles that used it, tokens first. Hermes merges auxiliary usage into these rows, so this table
// stands alone and is never summed into usageTotals above (#3369: its cost can pass the total for the same reason).
export function usageModels(rows, company) {
  const byModel = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    // A profile the Engine did not answer has no model rows: the table would be a subtotal, so it is not shown (#3369).
    if (!row.models) { complete = false; continue; }
    for (const model of row.models) {
      const seen = byModel.get(model.model) ?? { model: model.model, input: 0, output: 0, sessions: 0, cost: 0, known: true };
      seen.input += model.input;
      seen.output += model.output;
      seen.sessions += model.sessions;
      if (model.cost === null || model.cost === undefined) seen.known = false; else seen.cost += model.cost;
      byModel.set(model.model, seen);
    }
  }
  if (!complete) return null;
  return [...byModel.values()].map(({ known, ...model }) => ({ ...model, cost: known ? model.cost : null }))
    .sort((a, b) => (b.input + b.output) - (a.input + a.output) || a.model.localeCompare(b.model));
}

// The Engine's per-day rows of one company (#3369, #3996), each calendar day's sessions, tokens, API calls and estimated
// cost added across its profiles, newest first. A profile whose days the Engine did not answer makes the whole table
// null, never a subtotal; an answered empty list is an empty table. A day whose cost one profile did not answer reads
// as unknown.
export function usageDays(rows, company) {
  const byDay = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (!row.daily) { complete = false; continue; }
    for (const day of row.daily) {
      const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
      if (typeof day.day !== 'string' || !number(day.sessions) || !number(day.input) || !number(day.output) || !number(day.apiCalls)) { complete = false; continue; }
      const seen = byDay.get(day.day) ?? { day: day.day, sessions: 0, cost: 0, input: 0, output: 0, apiCalls: 0, known: true };
      seen.sessions += day.sessions; seen.input += day.input; seen.output += day.output; seen.apiCalls += day.apiCalls;
      if (day.cost === null || day.cost === undefined) seen.known = false; else seen.cost += day.cost;
      byDay.set(day.day, seen);
    }
  }
  if (!complete) return null;
  return [...byDay.values()].map(({ known, ...day }) => ({ ...day, cost: known ? day.cost : null }))
    .sort((a, b) => b.day.localeCompare(a.day));
}

// Total API calls the Engine reported for one company in the period (#3996), added across its profiles: null when a
// profile did not answer or did not report API calls, never a subtotal or a guessed zero.
export function usageApiCalls(rows, company) {
  let total = 0, known = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (row.input === null || row.output === null || row.sessions === null) { known = false; continue; }
    if (typeof row.apiCalls !== 'number' || !Number.isFinite(row.apiCalls)) { known = false; continue; }
    total += row.apiCalls;
  }
  return known ? total : null;
}

// The Skills one company's Agents leaned on in the period (#3996), each once with its loads and edits added across the
// profiles, most used first. A profile whose Skills breakdown the Engine did not answer makes the whole list null, never
// a subtotal; an answered empty list is an empty list.
export function usageSkills(rows, company) {
  const bySkill = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (!Array.isArray(row.skills)) { complete = false; continue; }
    for (const skill of row.skills) {
      const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
      if (!skill || typeof skill.skill !== 'string' || !number(skill.views) || !number(skill.edits) || !number(skill.total)) { complete = false; continue; }
      const seen = bySkill.get(skill.skill) ?? { skill: skill.skill, views: 0, edits: 0, total: 0, lastUsed: null };
      seen.views += skill.views; seen.edits += skill.edits; seen.total += skill.total;
      if (skill.lastUsed && (!seen.lastUsed || skill.lastUsed > seen.lastUsed)) seen.lastUsed = skill.lastUsed;
      bySkill.set(skill.skill, seen);
    }
  }
  if (!complete) return null;
  return [...bySkill.values()].sort((a, b) => b.total - a.total || a.skill.localeCompare(b.skill));
}

// The tools one company's Agents called in the period (#3996), each once with its calls added across the profiles, most
// called first and its share of all calls when the Engine reported any. Null when a profile's tools breakdown is missing.
export function usageTools(rows, company) {
  const byTool = new Map();
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (!Array.isArray(row.tools)) { complete = false; continue; }
    for (const tool of row.tools) {
      const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
      if (!tool || typeof tool.tool !== 'string' || !number(tool.count)) { complete = false; continue; }
      const seen = byTool.get(tool.tool) ?? { tool: tool.tool, count: 0 };
      seen.count += tool.count;
      byTool.set(tool.tool, seen);
    }
  }
  if (!complete) return null;
  const listed = [...byTool.values()].sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool));
  const all = listed.reduce((sum, tool) => sum + tool.count, 0);
  return listed.map(tool => ({ ...tool, percentage: all > 0 ? Math.round(tool.count / all * 1000) / 10 : null }));
}

// The hours of the day one company's Agents started sessions in (#4041), added across its profiles: 24 counts, or null
// when a profile's hour counts are unknown, never a partial histogram.
export function usageHours(rows, company) {
  const hours = Array(24).fill(0);
  let complete = true;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    const counts = row.hours;
    if (!Array.isArray(counts) || counts.length !== 24 || counts.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) { complete = false; continue; }
    for (let hour = 0; hour < 24; hour++) hours[hour] += counts[hour];
  }
  return complete ? hours : null;
}

// The hour of a 24-count histogram with the most runs (#4041), or null when it has none; ties keep the earlier hour.
export function usageBusiestHour(hours) {
  if (!Array.isArray(hours) || hours.length !== 24) return null;
  let busiest = null;
  for (let hour = 0; hour < 24; hour++) if (hours[hour] > 0 && (busiest === null || hours[hour] > hours[busiest])) busiest = hour;
  return busiest;
}

// How many whole days one company has gone without a failed run (#4041), across its profiles: the least of the
// profiles that had a failed run (the most recent failure), or `failedRun: false` when none did; null when a profile's
// failed-turn read is unknown, never an invented number.
export function usageStreak(rows, company) {
  let complete = true, failed = false, days = null;
  for (const row of rows) {
    if (row.company_id !== company) continue;
    if (typeof row.failedRun !== 'boolean' || row.failedRun && (typeof row.streak !== 'number' || !Number.isFinite(row.streak) || row.streak < 0)) { complete = false; continue; }
    if (!row.failedRun) continue;
    failed = true;
    days = days === null ? row.streak : Math.min(days, row.streak);
  }
  if (!complete) return null;
  return failed ? { days, failedRun: true } : { days: null, failedRun: false };
}

// A cost in English: the Engine counts dollars, so the currency it names stays the dollar (#3369).
export const usageMoney = (value, locale) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(value);

// The Agent whose profile used the most tokens of one company in the period; null when Hermes answered for none of its
// profiles.
export function usageHeaviest(rows, company) {
  const counted = rows.filter(row => row.company_id === company && row.input !== null && row.output !== null);
  return counted.reduce((top, row) => !top || row.input + row.output > top.input + top.output ? row : top, null);
}

// Whether the period holds nothing to show: no tokens, sessions or per-model rows, and no profile Hermes could not be
// asked about, whose unknown usage is worth showing (#32, the empty period).
// A usage read to keep (#900, ADR 0030): every profile's usage known. A profile the Engine did not answer for reads as
// unknown (nulls), which makes the whole read a failed one, so the browser keeps its last good read and reads again.
export function usageRead(rows) {
  return Array.isArray(rows) && rows.every(row => row.input !== null && row.output !== null && row.sessions !== null);
}

export function usageEmpty(rows) {
  return !rows.some(row =>
    (row.input !== null && row.output !== null && row.sessions !== null && row.input + row.output + row.sessions > 0)
    || (typeof row.cost === 'number' && row.cost > 0)
    || (row.models ?? []).some(model => model.input + model.output + model.sessions > 0)
    || row.input === null);
}
