import { channels as everyChannel } from './brand.mjs';
import known from './check-words.json' with { type: 'json' };

// The Brand check (lab; GLOSSARY.md "Brand check"): a post read against its Company's kit and against what each channel
// really does with it, in the browser as the person types and on the server when an Agent saves. It is plain rules, no
// model: the same words always give the same answer, it costs nothing, and it answers before the key comes back up. It
// marks; the person decides. What only a reader can judge (the kit's `never` lines) is listed for them, never guessed.
//
// Arabic is read as people type it: with or without its marks, any hamza seat, ة as ه, and a word after its article or a
// joined و, ف, ب, ل, ك, so banning «رخيص» finds «والرخيص» too.

/** @typedef {import('./brand.mjs').Kit} Kit */
/** @typedef {{field:'caption'|'title'|'slides'|'channels'|'link',level:'fix'|'look',rule:string,values:(string|number)[],channel?:string,start?:number,end?:number,swap?:string}} Finding */
/** @typedef {{title?:string,caption?:string,variants?:Record<string,string>,channels?:string[],format?:string,slides?:any[],link?:string|null}} Checked */

// What each channel takes and shows: the most a caption may hold, where it folds behind "more", whether a link in the
// caption is a link, and how many slides or hashtags it takes. As the platforms document them.
/** @type {Record<string,{most:number,fold:number,links:boolean,tags:number,slides:number}>} */
export const channelLimits = {
 instagram: { most: 2200, fold: 125, links: false, tags: 30, slides: 20 },
 facebook: { most: 63206, fold: 125, links: true, tags: 30, slides: 10 },
 tiktok: { most: 2200, fold: 100, links: false, tags: 30, slides: 35 },
 linkedin: { most: 3000, fold: 210, links: true, tags: 30, slides: 20 },
 x: { most: 280, fold: 280, links: true, tags: 30, slides: 4 },
 email: { most: 10000, fold: 0, links: true, tags: 0, slides: 20 },
 blog: { most: 10000, fold: 0, links: true, tags: 0, slides: 20 },
};

const marks = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/;
const letter = /** @type {Record<string,string>} */ (known.letters);
/** A text folded for matching, with where each kept letter was. @param {string} text */
function folded(text) {
 let out = ''; const at = [];
 for (let i = 0; i < text.length; i++) {
  const char = text[i];
  if (marks.test(char)) continue;
  const low = (letter[char] ?? char).toLowerCase();
  for (const one of low) { out += one; at.push(i); }
 }
 at.push(text.length);
 return { text: out, at };
}
const wordy = /[\p{L}\p{N}]/u;
const arabic = /[\u0621-\u064A]/;
/** Every place a word or phrase stands on its own in a text. @param {{text:string,at:number[]}} within @param {string} words */
function places(within, words) {
 const wanted = folded(words.trim()).text.replace(/\s+/g, ' ');
 /** @type {{start:number,end:number}[]} */
 const found = [];
 if (!wanted) return found;
 const isArabic = arabic.test(wanted);
 for (let from = 0; ;) {
  const start = within.text.indexOf(wanted, from);
  if (start < 0) return found;
  from = start + 1;
  const end = start + wanted.length;
  let head = start;
  while (head > 0 && wordy.test(within.text[head - 1])) head--;
  const before = within.text.slice(head, start), after = within.text[end] ?? '';
  // An Arabic word keeps its joined letters and its article, and may carry a short ending of its own.
  const opens = !before || isArabic && /^[وفبلك]?(ال|لل|ل)?$/.test(before);
  const tail = isArabic ? (/^[\u0621-\u064A]*/.exec(within.text.slice(end))?.[0] ?? '') : '';
  const closes = !after || !wordy.test(after) || isArabic && /^(ه|ات|ين|ون|ها|نا|كم|هم|ك|ي)$/.test(tail);
  if (opens && closes) found.push({ start: within.at[start], end: within.at[end - 1] + 1 });
 }
}

const price = /(?:(?:EGP|USD|SAR|AED|EUR|GBP|LE|L\.E\.?)\s?\d+(?:[.,]\d+)*|[$€£]\s?\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s?(?:EGP|USD|SAR|AED|EUR|GBP|LE\b|L\.E\.?|dollars?|pounds?|euros?|جنيه|جنيها|ج\.م\.?|ريال|درهم|دولار)|[٠-٩][٠-٩,.]*\s?(?:جنيه|جنيها|ج\.م\.?|ريال|درهم|دولار))/giu;
// Promises a post cannot keep, the kind ad reviewers and customers both catch. English and Arabic.
const promises = known.promises;
const callWords = known.calls;
const tag = /(^|[\s(])#([\p{L}\p{N}_]+)/gu;
const emoji = /\p{Extended_Pictographic}(?:\u200d\p{Extended_Pictographic}|\ufe0f)*/gu;
const link = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|co|app|shop|store|eg|sa|ae)(?:\/\S*)?\b/giu;

const ofBio = /\bbio\b|بايو/iu;
/** The Company's calls to action that make sense on these channels: “the link in bio” is none where a post holds its own
 * link and has no bio beside it, as an email. @param {Kit} kit @param {string[]} channels */
export const callsFor = (kit, channels) => channels.length && channels.every(channel => channelLimits[channel]?.links) ? kit.calls.filter(call => !ofBio.test(call)) : kit.calls;
/** What a channel's own caption is: its variant where one was written, else the post's. @param {Checked} post @param {string} channel */
export const captionFor = (post, channel) => post.variants?.[channel] || post.caption || '';
/** How long a caption is as its channel counts it: X counts every link as 23. @param {string} caption @param {string} channel */
export const lengthOn = (caption, channel) => [...(channel === 'x' ? caption.replace(link, 'x'.repeat(23)) : caption)].length;
/** What a slide says, for the word rules. @param {any} slide */
const slideWords = slide => [slide?.kicker, slide?.title, slide?.body, ...(Array.isArray(slide?.items) ? slide.items : [])].filter(one => typeof one === 'string' && one).join('\n');

/**
 * What a post has against its Company's kit and its channels, worst first.
 * @param {Checked} post @param {Kit} kit @returns {Finding[]}
 */
export function checkPost(post, kit) {
 /** @type {Finding[]} */
 const found = [];
 const caption = post.caption ?? '', slides = Array.isArray(post.slides) ? post.slides : [];
 const on = (post.channels ?? []).filter(channel => everyChannel.includes(channel));
 const shown = slides.map(slideWords).filter(Boolean).join('\n');
 const parts = /** @type {['caption'|'title'|'slides',string][]} */ ([['caption', caption], ['slides', shown]]);
 for (const [field, words] of parts) {
  if (!words) continue;
  const read = folded(words);
  const at = (/** @type {{start:number,end:number}} */ place) => field === 'caption' ? place : {};
  for (const { avoid, use } of kit.words) for (const place of places(read, avoid)) found.push({ field, level: 'fix', rule: use ? 'wordSwap' : 'wordAvoid', values: [words.slice(place.start, place.end), use], ...at(place), ...(use ? { swap: use } : {}) });
  if (!kit.rules.prices) for (const match of words.matchAll(price)) found.push({ field, level: 'fix', rule: 'price', values: [match[0].trim()], ...at({ start: match.index, end: match.index + match[0].length }) });
  if (kit.rules.promises) {
   const taken = /** @type {{start:number,end:number}[]} */ ([]);
   for (const promise of promises) for (const place of places(read, promise)) {
    if (taken.some(one => place.start < one.end && one.start < place.end)) continue;
    taken.push(place); found.push({ field, level: 'fix', rule: 'promise', values: [words.slice(place.start, place.end)], ...at(place) });
   }
  }
  if (kit.rules.shouting) {
   for (const match of words.matchAll(/!{2,}|！{2,}/g)) found.push({ field, level: 'look', rule: 'exclaim', values: [], ...at({ start: match.index, end: match.index + match[0].length }), swap: '!' });
   const loud = field === 'caption' ? words.match(/\b[A-Z]{4,}\b(?:\s+\b[A-Z]{2,}\b)+/) : null;
   if (loud?.index !== undefined) found.push({ field, level: 'look', rule: 'shouting', values: [loud[0]], start: loud.index, end: loud.index + loud[0].length });
  }
 }
 if (caption) {
  const tags = [...caption.matchAll(tag)], social = on.some(channel => channelLimits[channel].tags);
  if (tags.length > kit.rules.hashtags && social) { const extra = tags[kit.rules.hashtags]; found.push({ field: 'caption', level: 'look', rule: 'hashtags', values: [tags.length, kit.rules.hashtags], start: extra.index + extra[1].length, end: tags[tags.length - 1].index + tags[tags.length - 1][0].length }); }
  const faces = caption.match(emoji)?.length ?? 0;
  if (faces > kit.rules.emoji) found.push({ field: 'caption', level: 'look', rule: 'emoji', values: [faces, kit.rules.emoji] });
  if (kit.rules.call) {
   const read = folded(caption);
   if (![...kit.calls, ...callWords].some(call => places(read, call).length) && !caption.includes('?') && !caption.includes('؟')) found.push({ field: 'caption', level: 'look', rule: 'call', values: [], ...(callsFor(kit, on)[0] ? { swap: callsFor(kit, on)[0] } : {}) });
  }
 }
 for (const channel of on) {
  const words = captionFor(post, channel), limits = channelLimits[channel], length = lengthOn(words, channel);
  if (length > limits.most) found.push({ field: 'caption', level: 'fix', rule: 'long', values: [length, limits.most], channel });
  if (!limits.links && words) { const match = [...words.matchAll(link)][0]; if (match) found.push({ field: 'caption', level: 'look', rule: 'deadLink', values: [match[0]], channel, ...(words === caption ? { start: match.index, end: match.index + match[0].length } : {}) }); }
  if (slides.length > limits.slides) found.push({ field: 'slides', level: 'fix', rule: 'slides', values: [slides.length, limits.slides], channel });
 }
 // The first line does the work: a caption whose opening sentence runs past the fold is cut mid-thought.
 const folds = on.filter(channel => channelLimits[channel].fold && channelLimits[channel].fold < 280);
 if (caption && folds.length) {
  const fold = Math.min(...folds.map(channel => channelLimits[channel].fold)), first = caption.split('\n')[0];
  const sentence = /^.*?[.!?؟…](?=\s|$)/u.exec(first)?.[0] ?? first;
  if ([...sentence].length > fold) found.push({ field: 'caption', level: 'look', rule: 'fold', values: [fold], start: 0, end: sentence.length });
 }
 const visual = on.some(channel => ['instagram', 'tiktok'].includes(channel));
 if (visual && !slides.length) found.push({ field: 'slides', level: 'fix', rule: 'noPicture', values: [] });
 if (!on.length) found.push({ field: 'channels', level: 'fix', rule: 'noChannel', values: [] });
 if (!caption.trim() && !slides.length) found.push({ field: 'caption', level: 'fix', rule: 'empty', values: [] });
 return found.sort((a, b) => a.level === b.level ? (a.start ?? 1e9) - (b.start ?? 1e9) : a.level === 'fix' ? -1 : 1);
}
