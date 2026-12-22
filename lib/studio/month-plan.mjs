import { channelFormats, dayAfter, formatsFor, placeIn, weekday } from './posts.mjs';
import { partOf, whatWorks } from './learn.mjs';
import { seedOf } from './slides.mjs';

// A month's plan with no model (lab): the empty days of a month filled from the Company's Brand alone. It keeps the week's
// rhythm, shares the posts out as the pillars ask (counting what is already there), never puts one pillar two posts running
// while it can help it, marks the key dates, and leans on the time and the format the Company's own posts did best with. What
// each post is about is an angle, a starting point in words; a person changes it, or an Agent writes from it.

/** @typedef {{key:string,day:string,time:string,pillar:string,offering:string,format:string,channels:string[],angle:string,about:string,date:string}} Slot */

// The angles each kind of pillar is planned from, their words in lib/messages/studio.en.json (`angle_<key>`): the first that
// a pillar's own name speaks of, else the ones that suit any.
/** @type {[RegExp,string[]][]} */
const angles = [
 [/offer|shop|sell|sale|product|promo|book|عرض|عروض|منتج|بيع/iu, ['why', 'inside', 'forwho', 'before', 'last', 'compare']],
 [/customer|client|review|people|drinker|member|guest|community|عميل|عملاء|ناس/iu, ['words', 'day', 'first', 'askthem', 'thanks']],
 [/behind|inside|story|stories|team|roast|kitchen|maker|كواليس|قصة|فريق/iu, ['made', 'person', 'wrong', 'place', 'choice']],
 [/teach|learn|tip|how|guide|brew|better|educat|تعليم|نصيحة|نصائح|شرح/iu, ['mistake', 'steps', 'question', 'myth', 'small', 'compare']],
];
const anyAngle = ['question', 'mistake', 'made', 'words', 'steps', 'small'];
const anglesOf = (/** @type {string} */ name) => angles.find(([about]) => about.test(name))?.[1] ?? anyAngle;

/**
 * @param {{kit:import('./brand.mjs').Kit,posts:import('./posts.mjs').Post[],month:string,now:number,zone:string,turn?:number}} given
 * @returns {{slots:Slot[],leans:{part:string|null,format:string|null,lift:number}}}
 */
export function planMonth({ kit, posts, month, now, zone, turn = 0 }) {
 const { rhythm, pillars, offerings } = kit, today = placeIn(now, zone).day;
 const live = posts.filter(post => !post.archived), learned = whatWorks(live, zone);
 /** @type {Map<string,typeof live>} */ const taken = new Map();
 for (const post of live) if (post.at) { const { day } = placeIn(post.at, zone); taken.set(day, [...(taken.get(day) ?? []), post]); }
 const first = `${month}-01`, start = first > today ? first : dayAfter(today, 1);
 /** @type {string[]} */ const days = [];
 for (let day = start; day.slice(0, 7) === month; day = dayAfter(day, 1)) days.push(day);
 const random = roller(seedOf(`${month}:${turn}`));

 // The time and the format its own posts did best with, among the ones the Brand allows.
 const times = [...rhythm.times].sort((a, b) => (liftOf(learned.part, partOf(b)) - liftOf(learned.part, partOf(a))) || a.localeCompare(b));
 const lift = liftOf(learned.part, partOf(times[0])), leansTime = times.length > 1 && lift >= 1.15;
 const social = rhythm.channels.filter(channel => !['email', 'blog'].includes(channel)), channels = social.length ? social : rhythm.channels;
 const fits = formatsFor(channels).filter(format => channels.every(channel => channelFormats[channel].includes(format)) && !['story', 'reel'].includes(format));
 const formats = (fits.length ? fits : formatsFor(channels)).sort((a, b) => liftOf(learned.format, b) - liftOf(learned.format, a));
 const leansFormat = formats.length > 1 && liftOf(learned.format, formats[0]) >= 1.15;

 // The days: each key date first, then each week's rhythm less what the week already holds, its days as far apart as they go.
 const dated = new Map(kit.dates.map(one => [one.date, one.name]));
 const chosen = new Set(days.filter(day => dated.has(day) && !taken.has(day)));
 /** @type {Map<string,string[]>} */ const weeks = new Map();
 for (const day of days) { const from = dayAfter(day, -((weekday(day) - rhythm.weekStart + 7) % 7)); weeks.set(from, [...(weeks.get(from) ?? []), day]); }
 for (const [from, open] of weeks) {
  const held = Array.from({ length: 7 }, (_, at) => dayAfter(from, at)).reduce((sum, day) => sum + (taken.get(day)?.length ?? 0) + (chosen.has(day) ? 1 : 0), 0);
  // A week the month holds only a part of gets that part of its posts.
  const on = open.filter(day => rhythm.days.includes(weekday(day))).length, part = rhythm.days.length ? on / rhythm.days.length : open.length / 7;
  const wanted = Math.min(rhythm.perWeek - held, Math.round(rhythm.perWeek * part)), free = open.filter(day => !taken.has(day) && !chosen.has(day));
  const usual = free.filter(day => rhythm.days.includes(weekday(day))), other = free.filter(day => !usual.includes(day));
  for (const day of spread(usual, wanted, turn)) chosen.add(day);
  if (usual.length < wanted) for (const day of spread(other, wanted - usual.length, turn)) chosen.add(day);
 }

 // The pillars: each slot goes to the pillar furthest behind its share of the month, the last one's only when it must.
 const count = Object.fromEntries(pillars.map(one => [one.key, live.filter(post => post.at && placeIn(post.at, zone).day.startsWith(month) && post.content.pillar === one.key).length]));
 const used = /** @type {Record<string,number>} */ ({});
 let last = '', offered = Math.floor(random() * 8);
 const slots = [...chosen].sort().map((day, at) => {
  const total = Object.values(count).reduce((sum, one) => sum + one, 0) + 1;
  const behind = pillars.map(one => ({ one, by: one.share / 100 * total - count[one.key] - (one.key === last ? .75 : 0) + random() * .12 })).sort((a, b) => b.by - a.by);
  const pillar = behind[0]?.one; if (pillar) { count[pillar.key]++; last = pillar.key; }
  const name = pillar?.name ?? '', list = anglesOf(name), turnOf = used[last] ??= Math.floor(random() * list.length); used[last]++;
  const sells = angles[0][0].test(name), offering = sells && offerings.length ? offerings[offered++ % offerings.length] : null;
  return { key: `${day}:${turn}`, day, time: leansTime ? times[at % 4 === 3 ? 1 : 0] : rhythm.times[at % rhythm.times.length], pillar: pillar?.key ?? '', offering: offering?.key ?? '',
   format: leansFormat ? formats[at % 3 === 2 ? 1 : 0] : formats[Math.floor(random() * formats.length)], channels, angle: dated.has(day) ? 'date' : list[turnOf % list.length], about: offering?.name ?? '', date: dated.get(day) ?? '' };
 });
 return { slots, leans: { part: leansTime ? partOf(times[0]) : null, format: leansFormat ? formats[0] : null, lift: leansTime ? lift : leansFormat ? liftOf(learned.format, formats[0]) : 1 } };
}
const liftOf = (/** @type {import('./learn.mjs').Group[]} */ groups, /** @type {string} */ key) => groups.find(one => one.key === key)?.lift ?? 1;
/** So many of a list of days, as evenly apart as they go. @param {string[]} days @param {number} wanted @param {number} turn */
function spread(days, wanted, turn) {
 if (wanted <= 0) return [];
 if (wanted >= days.length) return days;
 const step = days.length / wanted, shift = turn % 2 ? step * .6 : 0;
 return [...new Set(Array.from({ length: wanted }, (_, at) => days[Math.min(days.length - 1, Math.floor(at * step + shift))]))];
}
/** @param {number} seed */
function roller(seed) { let at = seed || 1; return () => { at = Math.imul(at ^ at >>> 15, 2246822519) >>> 0; at = Math.imul(at ^ at >>> 13, 3266489917) >>> 0; return ((at ^= at >>> 16) >>> 0) / 4294967296; }; }
