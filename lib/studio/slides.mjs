import { inkOn, plainKit } from './brand.mjs';
import { callsFor } from './check.mjs';

// The slides of a post (lab): what a slide says, never how it is placed. A person or an Agent writes the words and picks
// a kind; the Company's palette, typeface and art do the rest (app/studio/slide.tsx draws it), so every post of a Company
// looks like that Company with no file, no model and no designer, and a new palette redraws every slide ever made.

/** @typedef {'headline'|'quote'|'number'|'list'|'photo'|'split'|'event'} SlideKind */
/** @typedef {{t:SlideKind,kicker:string,title:string,body:string,items:string[],art:string,ground:number,media:string}} Slide */
/** @typedef {import('./brand.mjs').Kit} Kit */

export const slideKinds = ['headline', 'quote', 'number', 'list', 'photo', 'split', 'event'];
export const slideArts = ['none', 'arcs', 'sun', 'waves', 'dots', 'blocks', 'petals'];
// Each format's frame: the picture's own size in pixels, as its channels take it, and its unit, 1/100 of the width a
// 4:5 slide of the same height would have, so words keep their weight on a wide cover and on a tall story.
/** @type {Record<string,{w:number,h:number,unit:number,slides:number}>} */
export const formats = {
 post: { w: 1080, h: 1350, unit: 10.8, slides: 1 },
 carousel: { w: 1080, h: 1350, unit: 10.8, slides: 10 },
 reel: { w: 1080, h: 1920, unit: 10.8, slides: 1 },
 story: { w: 1080, h: 1920, unit: 10.8, slides: 8 },
 article: { w: 1600, h: 900, unit: 8.4, slides: 1 },
 email: { w: 1200, h: 800, unit: 7.4, slides: 1 },
};
export const formatNames = Object.keys(formats);
export const mostSlides = 10;

const line = (/** @type {unknown} */ value, /** @type {number} */ most) => typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, most) : '';
/** A media name as the Studio's store gives it (lib/studio/media.mjs), or none. @param {unknown} value */
export const mediaName = value => typeof value === 'string' && /^[0-9a-f-]{36}\.(png|jpg|webp|gif|mp4|webm)$/.test(value) ? value : '';
/** One slide as it is kept, from anything. @param {any} value @returns {Slide} */
export function cleanSlide(value) {
 const one = value && typeof value === 'object' ? value : {};
 return {
  t: slideKinds.includes(one.t) ? one.t : 'headline',
  kicker: line(one.kicker, 60), title: line(one.title, 260), body: line(one.body, 400),
  items: (Array.isArray(one.items) ? one.items : []).slice(0, 6).map((/** @type {unknown} */ item) => line(item, 140)).filter(Boolean),
  art: slideArts.includes(one.art) ? one.art : 'none',
  ground: Number.isInteger(one.ground) && one.ground >= 0 && one.ground <= 3 ? one.ground : 0,
  media: mediaName(one.media),
 };
}
/** @param {unknown} value @returns {Slide[]} */
export const cleanSlides = value => (Array.isArray(value) ? value : []).slice(0, mostSlides).map(cleanSlide);

/** A number any text always gives the same, for the art's own arrangement. @param {string} text */
export function seedOf(text) { let hash = 2166136261; for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); } return hash >>> 0; }

/** The four grounds a slide may stand on, with the ink, the mark's colour and the art's two on each. @param {Kit['palette']} palette @param {number} ground */
export function groundOf(palette, ground) {
 const { ink, paper, accent, second } = palette;
 const back = [paper, ink, accent, second][ground] ?? paper;
 const words = inkOn(back, palette);
 const others = [accent, second, paper, ink].filter(colour => colour !== back);
 return { back, words, art: [others[0], others[1]] };
}

const arabic = /[\u0600-\u06FF]/;
const sentences = (/** @type {string} */ text) => (text.match(/[^.!?؟\n]+[.!?؟]*/gu) ?? []).map(one => one.trim()).filter(Boolean);
const plain = (/** @type {string} */ text) => text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '$1').replace(/https?:\/\/\S+/g, '').replace(/[ \t]+/g, ' ').trim();
const short = (/** @type {string} */ text, /** @type {number} */ most) => { if (text.length <= most) return text; const cut = text.slice(0, most); return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), most * 0.6)).replace(/[\s,;:،–—-]+$/u, '')}…`; };
const dropDot = (/** @type {string} */ text) => text.replace(/(?<!\.)\.$/, '').trim();

/**
 * Slides made from a post's own words, with no model: its first sentence is the headline, its list a list, a quotation a
 * quote, a figure a big number, and its call to action the last slide. `turn` picks another arrangement of the same words.
 * @param {{title?:string,caption?:string,format?:string,pillar?:string,channels?:string[]}} post @param {Kit} [kit] @param {number} [turn] @returns {Slide[]}
 */
export function designSlides(post, kit = plainKit, turn = 0) {
 const text = plain(post.caption ?? ''), format = formats[post.format ?? 'post'] ? post.format ?? 'post' : 'post';
 const lines = text.split('\n').map(one => one.trim()).filter(Boolean);
 const bullet = /^(?:[-*•✓✔–]|\d{1,2}[.)،]|[٠-٩]{1,2}[.)])\s*/u;
 const items = lines.filter(one => bullet.test(one)).map(one => dropDot(one.replace(bullet, '')));
 const wide = format === 'article' || format === 'email';
 // An email opens with a greeting and an article under its title: their cover says the title, and the first real line under it.
 const said = [...(wide && post.title ? [post.title] : []), ...lines.filter(one => !bullet.test(one) && !(wide && /^[^.!?]{1,40},$/.test(one))).flatMap(sentences)];
 const quote = /[“"«]([^”"»]{12,220})[”"»]/u.exec(text)?.[1];
 // A short first line is one thought, however many sentences it is (“Sour cup? Grind finer.”).
 const opening = lines.find(one => !bullet.test(one)) ?? '';
 const headline = dropDot(short(!wide && opening.length <= 64 && items.length ? opening : said[0] ?? post.title ?? '', 120));
 const seed = seedOf(headline || post.title || 'slide') + turn;
 const arts = slideArts.slice(1), art = arts[seed % arts.length];
 const pillar = kit.pillars.find(one => one.key === post.pillar);
 const kicker = pillar?.name ?? '';
 const order = [[1, 0, 2, 0, 3], [2, 0, 1, 0, 3], [0, 1, 0, 2, 1], [3, 1, 0, 0, 2]][seed % 4];
 const slide = (/** @type {Partial<Slide>} */ one, /** @type {number} */ at) => cleanSlide({ art: 'none', ground: order[at % order.length], ...one });
 const event = /** @type {RegExpExecArray|null} */ (/\b((?:mon|tues|wednes|thurs|fri|satur|sun)day\b[^.,!?\n]{0,40}|\d{1,2}(?::\d{2})?\s?(?:am|pm)\b[^.,!?\n]{0,24})/i.exec(text))?.[0];
 const figure = /(?:^|\s)(\d[\d,.]*\s?(?:%|x|k|m|days?|hours?|minutes?|years?|kg|g|km)|\d{2,}[\d,.]*%?)(?=\s|[.,!?]|$)/iu.exec(text);
 const cover = slide({ t: 'headline', kicker, title: headline || (post.title ?? ''), body: format === 'carousel' ? '' : dropDot(short(said[1] ?? '', 140)), art }, 0);
 if (format !== 'carousel') {
  if (quote && turn % 3 !== 2) return [slide({ t: 'quote', kicker, title: quote, body: '', art: turn % 2 ? art : 'none' }, 0)];
  if (items.length >= 2) return [slide({ t: 'list', kicker, title: headline, items, art: 'none' }, 0)];
  if (figure && turn % 3 === 1) return [slide({ t: 'number', kicker, title: figure[1].trim(), body: headline, art }, 0)];
  if (event && turn % 3 === 0 && said.length > 1) return [slide({ t: 'event', kicker: dropDot(short(event.trim(), 48)), title: headline, body: dropDot(short(said[1] ?? '', 120)), art }, 0)];
  return [cover];
 }
 // The last thing said is what to do next: it is the last slide's, never a heading on the way there.
 const out = [cover], middle = said.slice(1, -1), asks = callsFor(kit, post.channels ?? []), calls = said.length > 1 ? said[said.length - 1] : asks[0] ?? '';
 if (quote) out.push(slide({ t: 'quote', title: quote }, 1));
 if (items.length) {
  if (items.length > 4 || items.some(item => item.length > 70)) items.slice(0, 6).forEach((item, at) => out.push(slide({ t: 'number', title: arabic.test(item) ? (at + 1).toLocaleString('ar-EG') : String(at + 1), body: item }, at + 1)));
  else out.push(slide({ t: 'list', title: dropDot(short(middle.shift() ?? (post.title || headline), 80)), items }, 1));
 }
 for (const one of middle) { if (out.length >= 6 || one === quote) continue; if (one.length >= 14) out.push(slide({ t: 'headline', title: dropDot(short(one, 150)) }, out.length)); }
 if (calls) out.push(slide({ t: 'headline', kicker: '', title: dropDot(short(calls, 110)), body: asks.find(call => dropDot(call) !== dropDot(calls)) ?? '', art: arts[(seed + 1) % arts.length] }, out.length));
 return out.slice(0, mostSlides);
}
