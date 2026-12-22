import { channels as everyChannel, keyOf } from './brand.mjs';
import { cleanSlides, formatNames } from './slides.mjs';

// A post of the Studio as everything in gtmworks reads it (lab): the page, the server, the Agents' tools and an outside
// assistant's all clean its words here, so a post is one shape whoever wrote it. public.posts keeps it.

/** @typedef {{title:string,caption:string,variants:Record<string,string>,channels:string[],format:string,pillar:string,offering:string,link:string,brief:string,slides:import('./slides.mjs').Slide[]}} Content */
/** @typedef {'idea'|'draft'|'review'|'changes'|'approved'|'published'} Status */
/** @typedef {{id:string,content:Content,status:Status,at:string|null,revision:number,person:string|null,agent:string|null,decidedBy:string|null,decidedAt:string|null,note:string|null,publishedAt:string|null,url:string|null,numbers:Record<string,number>,created:string,updated:string,archived:string|null}} Post */

/** @type {Status[]} */
export const statuses = ['idea', 'draft', 'review', 'changes', 'approved', 'published'];
export const countNames = ['reach', 'likes', 'comments', 'saves', 'shares', 'clicks'];
// The formats each channel takes, its usual one first: a post keeps one format, and the picker offers what its channels share.
/** @type {Record<string,string[]>} */
export const channelFormats = {
 instagram: ['post', 'carousel', 'reel', 'story'], facebook: ['post', 'carousel', 'reel', 'story'], tiktok: ['reel', 'carousel'],
 linkedin: ['post', 'carousel', 'article'], x: ['post', 'article'], email: ['email'], blog: ['article'],
};
/** The formats a set of channels can all show, or every format when they share none. @param {string[]} on */
export function formatsFor(on) {
 const shared = formatNames.filter(format => on.every(channel => channelFormats[channel]?.includes(format)));
 return shared.length ? shared : formatNames;
}

const text = (/** @type {unknown} */ value, /** @type {number} */ most) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').slice(0, most) : '';
const line = (/** @type {unknown} */ value, /** @type {number} */ most) => text(value, most * 2).replace(/\s+/g, ' ').trim().slice(0, most);
/** A web address as a post may carry it, or nothing. @param {unknown} value */
export function cleanLink(value) {
 const said = line(value, 2000);
 if (!said) return '';
 try { const url = new URL(/^[a-z]+:\/\//i.test(said) ? said : `https://${said}`); return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : ''; } catch { return ''; }
}
/** A post's words as they are kept, from anything. @param {any} value @returns {Content} */
export function cleanContent(value) {
 const one = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
 const channels = everyChannel.filter(channel => Array.isArray(one.channels) && one.channels.includes(channel));
 const variants = one.variants && typeof one.variants === 'object' ? one.variants : {};
 return {
  title: line(one.title, 140), caption: text(one.caption, 10000),
  variants: Object.fromEntries(channels.flatMap(channel => { const said = text(variants[channel], 10000); return said.trim() ? [[channel, said]] : []; })),
  channels, format: formatNames.includes(one.format) ? one.format : formatsFor(channels)[0],
  pillar: typeof one.pillar === 'string' ? keyOf(one.pillar) : '', offering: typeof one.offering === 'string' ? keyOf(one.offering) : '',
  link: cleanLink(one.link), brief: text(one.brief, 3000), slides: cleanSlides(one.slides),
 };
}
/** What a post is called wherever it is one line: its title, else its first words. @param {Content} content */
export function postName(content) {
 const said = content.title || content.caption.split('\n').find(one => one.trim()) || content.slides.find(one => one.title)?.title || '';
 return said.length > 90 ? `${said.slice(0, 88).trimEnd()}…` : said.trim();
}
/** Whether a post is behind its day: due and still not out. @param {Post} post @param {number} now */
export const isLate = (post, now) => post.status !== 'published' && !!post.at && Date.parse(post.at) < now;

/**
 * How a set of posts shares out between the pillars, beside what the Brand asks for, in the kit's own order.
 * @param {{content:Content}[]} posts @param {import('./brand.mjs').Pillar[]} pillars
 */
export function pillarBalance(posts, pillars) {
 const counted = posts.filter(post => pillars.some(one => one.key === post.content.pillar)).length;
 return pillars.map(one => { const count = posts.filter(post => post.content.pillar === one.key).length; return { ...one, count, part: counted ? Math.round(count * 100 / counted) : 0 }; });
}

// ---- days and times in one zone ----
/** @type {Map<string,Intl.DateTimeFormat>} */
const clocks = new Map();
const clockOf = (/** @type {string} */ zone) => {
 let clock = clocks.get(zone);
 if (!clock) { clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); clocks.set(zone, clock); }
 return clock;
};
/** An instant's day (YYYY-MM-DD) and time (HH:MM) as a clock in a zone shows them. @param {number|string|Date} instant @param {string} zone */
export function placeIn(instant, zone) {
 const parts = Object.fromEntries(clockOf(zone).formatToParts(new Date(instant)).map(part => [part.type, part.value]));
 return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
/** The instant a clock in a zone shows a day and a time, as an ISO string. @param {string} day @param {string} time @param {string} zone */
export function instantOf(day, time, zone) {
 const wanted = Date.parse(`${day}T${time}:00Z`);
 let guess = wanted;
 // The zone's own offset at the instant, asked twice so a day the clocks change on lands right.
 for (let turn = 0; turn < 2; turn++) { const shown = placeIn(guess, zone); guess += wanted - Date.parse(`${shown.day}T${shown.time}:00Z`); }
 return new Date(guess).toISOString();
}
/** A day some days on. @param {string} day @param {number} by */
export const dayAfter = (day, by) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86400000).toISOString().slice(0, 10);
/** A day's place in the week, 0 for Sunday. @param {string} day */
export const weekday = day => new Date(`${day}T00:00:00Z`).getUTCDay();
/** The weeks that show a month (YYYY-MM), each seven days, from the day the week starts on. @param {string} month @param {number} weekStart */
export function monthWeeks(month, weekStart) {
 const first = `${month}-01`, start = dayAfter(first, -((weekday(first) - weekStart + 7) % 7)), weeks = [];
 for (let at = start; at.slice(0, 7) <= month || at === start; at = dayAfter(at, 7)) weeks.push(Array.from({ length: 7 }, (_, day) => dayAfter(at, day)));
 return weeks;
}
/** The month some months on. @param {string} month @param {number} by */
export const monthAfter = (month, by) => { const [year, one] = month.split('-').map(Number); return new Date(Date.UTC(year, one - 1 + by, 1)).toISOString().slice(0, 7); };
