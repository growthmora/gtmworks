// @ts-check
import { channelFormats, dayAfter, formatsFor, instantOf, placeIn, weekday } from './studio/posts.mjs';
// A post said in one line in the search box (lab): "post tomorrow 9am instagram: Cold brew in winter", "idea why we slurp",
// in English or Arabic. The words that say when and where are read only off the two ends of the line, or off what stands
// before its colon, so a day or a channel inside the title stays part of the title; quotes keep the whole title as it is.
/** @typedef {{kind:'post'|'idea',title:string,day:string|null,time:string|null,at:string|null,channels:string[],format:string}} Quick */

const starts = /^\s*(?:(?:new|add)\s+)?(?:(posts?|reel|story|carousel|email|newsletter|blog)|(ideas?)|(بوست|منشور|ريل|ستوري|كاروسيل|إيميل|ايميل|مقال)|(فكر[ةه]))(?=$|[\s:،,])[\s:،,]*/iu;
/** What the first word asks for besides a post. @type {[RegExp,string,string[]][]} */
const shapes = [[/^(reel|ريل)$/iu, 'reel', []], [/^(story|ستوري)$/iu, 'story', []], [/^(carousel|كاروسيل)$/iu, 'carousel', []], [/^(email|newsletter|إيميل|ايميل)$/iu, 'email', ['email']], [/^(blog|مقال)$/iu, 'article', ['blog']]];
/** @type {[RegExp,string][]} */
const named = [[/^(?:instagram|insta|ig|انستا|إنستا|انستجرام|إنستجرام)$/iu, 'instagram'], [/^(?:facebook|fb|فيسبوك|فيس)$/iu, 'facebook'], [/^(?:tiktok|tik tok|تيك توك)$/iu, 'tiktok'], [/^(?:linkedin|لينكد ?إن|لينكدان)$/iu, 'linkedin'], [/^(?:x|twitter|تويتر)$/iu, 'x'], [/^(?:email|newsletter|إيميل|ايميل)$/iu, 'email'], [/^(?:blog|المدونة|مدونة)$/iu, 'blog']];
const channel = /(?:instagram|insta|ig|facebook|fb|tik ?tok|linkedin|twitter|email|newsletter|blog|انستا|إنستا|انستجرام|إنستجرام|فيسبوك|فيس|تيك توك|لينكد ?إن|لينكدان|تويتر|إيميل|ايميل|المدونة|مدونة)/u.source;
const joined = /\s*(?:,|،|\+|&|and|و)\s*/u.source;
const onto = /(?:on|for|to|على)\s+/u;
const several = `${channel}(?:${joined}(?:${channel}|x))*`;
const days = [/sun(?:day)?|الأحد|الاحد|الحد/u.source, /mon(?:day)?|الاثنين|الإثنين|الاتنين/u.source, /tue(?:s(?:day)?)?|الثلاثاء|التلات/u.source, /wed(?:nesday)?|الأربعاء|الاربعاء|الأربع|الاربع/u.source, /thu(?:rs?(?:day)?)?|الخميس/u.source, /fri(?:day)?|الجمعة|الجمعه/u.source, /sat(?:urday)?|السبت/u.source];
const months = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sep(?:t(?:ember)?)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];
/** The pieces that may stand at an end of the line, each with what it says. @type {[string,(said:RegExpExecArray,known:{today:string}) => Partial<{day:string,time:string,channels:string[]}>|null][]} */
const pieces = [
 [/(?:at\s+|الساعة\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*(am|pm|ص|م))?/u.source, said => clockOf(+said[1], +said[2], said[3])],
 [/(?:at\s+|الساعة\s+)?(1[0-2]|0?[1-9])\s*(am|pm|ص|م)/u.source, said => clockOf(+said[1], 0, said[2])],
 [/(?:at|الساعة)\s+(1\d|2[0-3]|0?\d)/u.source, said => clockOf(+said[1], 0, undefined)],
 [/(\d{4})-(\d\d)-(\d\d)/u.source, said => real(+said[1], +said[2], +said[3])],
 [String.raw`(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${months.join('|')})`, (said, { today }) => soonest(+said[1], monthOf(said[2]), today)],
 [String.raw`(?:on\s+)?(${months.join('|')})\s+(\d{1,2})(?:st|nd|rd|th)?`, (said, { today }) => soonest(+said[2], monthOf(said[1]), today)],
 [/(?:on\s+)?(\d{1,2})\/(\d{1,2})/u.source, (said, { today }) => soonest(+said[1], +said[2], today)],
 [/(?:in\s+|بعد\s+)(\d{1,2})\s+(?:days?|أيام|ايام|يوم)/u.source, (said, { today }) => ({ day: dayAfter(today, +said[1]) })],
 [/(?:today|النهارد[هة]|اليوم)/u.source, (_, { today }) => ({ day: today })],
 [/(?:tonight|الليلة|الليله)/u.source, (_, { today }) => ({ day: today, time: '20:00' })],
 [/(?:tomorrow|بكر[هةا]|غد[اًا]*)/u.source, (_, { today }) => ({ day: dayAfter(today, 1) })],
 [/(?:on\s+|this\s+|next\s+|يوم\s+)?/u.source + `(?:${days.map(one => `(${one})`).join('|')})`, (said, { today }) => { const wanted = said.slice(1).findIndex(Boolean); return { day: dayAfter(today, ((wanted - weekday(today) + 6) % 7) + 1) }; }],
 [`(?:${onto.source})?(${several})`, said => ({ channels: channelsIn(said[1]) })],
 [`${onto.source}(x(?:${joined}${channel})*)`, said => ({ channels: channelsIn(said[1]) })],
];
const monthOf = (/** @type {string} */ word) => months.findIndex(one => new RegExp(`^(?:${one})$`, 'i').test(word)) + 1;
const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
function clockOf(/** @type {number} */ hour, /** @type {number} */ minute, /** @type {string|undefined} */ half) {
 const late = /^(pm|م)$/i.test(half ?? ''), early = /^(am|ص)$/i.test(half ?? '');
 if (half && (hour < 1 || hour > 12)) return null;
 return { time: `${two(late && hour < 12 ? hour + 12 : early && hour === 12 ? 0 : hour)}:${two(minute)}` };
}
function real(/** @type {number} */ year, /** @type {number} */ month, /** @type {number} */ day) {
 const at = new Date(Date.UTC(year, month - 1, day)); return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? { day: at.toISOString().slice(0, 10) } : null;
}
/** A day with no year is the next one of that date. */
const soonest = (/** @type {number} */ day, /** @type {number} */ month, /** @type {string} */ today) => { const year = +today.slice(0, 4), one = real(year, month, day); return one && one.day < today ? real(year + 1, month, day) : one; };
const channelsIn = (/** @type {string} */ text) => [...new Set(text.split(new RegExp(joined, 'iu')).flatMap(word => named.flatMap(([like, key]) => like.test(word.trim()) ? [key] : [])))];

/** Every piece off one end of the line, until none is left there. @param {string} line @param {'start'|'end'} end @param {string} today @param {{day?:string,time?:string,channels?:string[]}} said */
function strip(line, end, today, said) {
 for (let more = true; more;) {
  more = false; line = line.replace(/^[\s,،]+|[\s,،]+$/gu, '');
  for (const [like, read] of pieces) {
   const found = new RegExp(end === 'end' ? `(?:^|[\\s,،])${like}$` : `^${like}(?=$|[\\s,،])`, 'iu').exec(line), means = found && read(/** @type {any} */(found), { today });
   if (!found || !means || Object.keys(means).some(key => key in said)) continue;
   Object.assign(said, means); line = end === 'end' ? line.slice(0, found.index) : line.slice(found[0].length); more = true; break;
  }
 }
 return line;
}

/** Whether the line begins as one: its first word is "post", "idea" or another of theirs. @param {string} line */
export const asksForPost = line => starts.test(line);

/**
 * What the line says to make, or null when it does not begin as one.
 * @param {string} line @param {{now:number,zone:string,times?:string[],channels?:string[]}} known @returns {Quick|null}
 */
export function quickPost(line, { now, zone, times = ['09:00'], channels = ['instagram'] }) {
 const begins = starts.exec(line); if (!begins) return null;
 const kind = begins[2] || begins[4] ? 'idea' : 'post', shape = shapes.find(([like]) => like.test(begins[1] ?? begins[3] ?? '')), today = placeIn(now, zone);
 /** @type {{day?:string,time?:string,channels?:string[]}} */
 const said = {}; let rest = line.slice(begins[0].length).trim();
 const quoted = /["“”«]([^"“”«»]+)["“”»]/u.exec(rest);
 if (quoted) { for (const part of [rest.slice(0, quoted.index), rest.slice(quoted.index + quoted[0].length)]) strip(part.replace(/:\s*$/u, ''), 'end', today.day, said); rest = quoted[1]; }
 else {
  const colon = rest.indexOf(':'), head = colon > 0 && !/^\d\d(?!\d)/.test(rest.slice(colon + 1)) ? rest.slice(0, colon) : null, before = { ...said };
  if (head !== null && !strip(head, 'end', today.day, before)) { Object.assign(said, before); rest = rest.slice(colon + 1); }
  rest = strip(rest, 'end', today.day, said);
 }
 const day = said.day ?? (said.time ? said.time > today.time ? today.day : dayAfter(today.day, 1) : null), time = day ? said.time ?? times[0] ?? '09:00' : null;
 const on = said.channels?.length ? said.channels : shape?.[2].length ? shape[2] : channels.slice(0, 2), takes = formatsFor(on);
 return { kind, title: rest.trim().slice(0, 200), day, time, at: day && time ? instantOf(day, time, zone) : null, channels: on, format: shape && takes.includes(shape[1]) ? shape[1] : channelFormats[on[0]]?.find(one => takes.includes(one)) ?? takes[0] };
}
