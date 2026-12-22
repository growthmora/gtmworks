import { placeIn, weekday } from './posts.mjs';

// What a Company's own published posts teach (lab): how much each one moved the people it reached, and which pillar, format,
// time and day do better than its usual post. Counted, never guessed: a group of one post teaches nothing, and what is
// said here is what the month's plan leans on (lib/studio/month-plan.mjs) and what Numbers shows.

/** @typedef {import('./posts.mjs').Post} Post */
/** @typedef {{key:string,count:number,rate:number,lift:number}} Group */

/** How many of every hundred people a post reached did something with it, or null while its reach is not told. @param {Pick<Post,'numbers'>} post */
export function rateOf({ numbers }) {
 const { reach = 0, likes = 0, comments = 0, saves = 0, shares = 0 } = numbers ?? {};
 return reach >= 20 ? (likes + comments + saves + shares) * 100 / reach : null;
}
const middle = (/** @type {number[]} */ values) => { const sorted = [...values].sort((a, b) => a - b), half = sorted.length >> 1; return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2; };
/** The part of the day a time is in. @param {string} time */
export const partOf = time => { const hour = Number(time.slice(0, 2)); return hour < 5 ? 'night' : hour < 11 ? 'morning' : hour < 15 ? 'midday' : hour < 18 ? 'afternoon' : 'evening'; };

/** @param {Post[]} posts @param {string} zone */
export function whatWorks(posts, zone) {
 const told = posts.flatMap(post => { const rate = post.status === 'published' && !post.archived ? rateOf(post) : null; if (rate === null) return []; const at = placeIn(post.at ?? post.publishedAt ?? 0, zone); return [{ post, rate, at }]; });
 const typical = told.length ? middle(told.map(one => one.rate)) : 0;
 const by = (/** @type {(one:typeof told[number])=>string} */ of) => {
  /** @type {Map<string,number[]>} */ const groups = new Map();
  for (const one of told) { const key = of(one); if (key) groups.set(key, [...(groups.get(key) ?? []), one.rate]); }
  return [...groups].filter(([, rates]) => rates.length >= 2).map(([key, rates]) => { const rate = middle(rates); return { key, count: rates.length, rate, lift: typical ? rate / typical : 1 }; }).sort((a, b) => b.rate - a.rate);
 };
 return {
  count: told.length, typical,
  pillar: by(one => one.post.content.pillar), format: by(one => one.post.content.format), part: by(one => partOf(one.at.time)),
  time: by(one => one.at.time), day: by(one => String(weekday(one.at.day))),
  best: [...told].sort((a, b) => b.rate - a.rate).slice(0, 5).map(one => ({ post: one.post, rate: one.rate })),
 };
}
/** The best of a set of groups, when it beats the Company's usual post by enough to say so. @param {Group[]} groups */
export const standout = groups => groups.length >= 2 && groups[0].lift >= 1.15 ? groups[0] : null;
