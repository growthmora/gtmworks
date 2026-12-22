import en from '../messages/studio.en.json' with { type: 'json' };
import { cleanKit } from './brand.mjs';
import { brandText } from './brand-skill.mjs';
import { captionFor, checkPost } from './check.mjs';
import { standout, whatWorks } from './learn.mjs';
import { cleanContent, countNames, formatsFor, instantOf, placeIn, postName } from './posts.mjs';
import { designSlides, formats, slideArts, slideKinds } from './slides.mjs';
import { isUuid } from '../uuid.mjs';

// The Studio for one who works it in words (lab): an Agent's tools (lib/studio/agent.mjs) and an outside assistant's
// (lib/outside-assistant-studio.ts) read and write posts through this one desk, so both see the same post, are told the same
// Brand check, and write by the same rules as the page. `hands` is how the posts are reached: as the Agent, or as the person.

/** @typedef {import('./posts.mjs').Post} Post */
/** @typedef {import('./posts.mjs').Content} Content */
/** @typedef {{posts:()=>Promise<Post[]|null>,kit:()=>Promise<unknown>,save:(post:string,content:Content,at:string|null,expected:number)=>Promise<Answer>,act:(post:string,act:string,note:string|null)=>Promise<Answer>,count:(post:string,numbers:Record<string,number>)=>Promise<Answer>,notes:(post:string)=>Promise<any[]>}} Hands */
/** @typedef {{post?:Post,error?:string}} Answer */

const words = /** @type {Record<string,string>} */ (en);
const said = (/** @type {string} */ key, /** @type {unknown[]} */ values) => (words[key] ?? key).replace(/\{(\d+)\}/g, (_, at) => String(values[Number(at)] ?? ''));
/** A finding of the Brand check as one line of words. @param {import('./check.mjs').Finding} find */
export function findingLine({ field, level, rule, values, channel, swap }) {
 const where = field === 'slides' && values.length && rule !== 'slides' ? `${words.findOnPicture} ` : '';
 return `${level === 'fix' ? 'FIX' : 'look'}: ${where}${said(`find_${rule}`, [values[0] ?? '', values[1] ?? '', channel ? words[`channel_${channel}`] : ''])}${rule === 'call' && swap ? ` For example: "${swap}".` : ''}`;
}

const wordsOf = (/** @type {import('./slides.mjs').Slide[]} */ slides) => JSON.stringify(slides.map(({ kicker, title, body, items }) => [kicker, title, body, items]));
/** Whether a post's slides still say only what the design made of its words: then they follow the words; ones a hand worded stay. @param {Content} content @param {import('./brand.mjs').Kit} kit */
const drawnFrom = (content, kit) => { const held = wordsOf(content.slides); return [0, 1, 2, 3, 4, 5].some(turn => held === wordsOf(designSlides(content, kit, turn))); };

const day = /^\d{4}-\d{2}-\d{2}$/, time = /^([01]\d|2[0-3]):[0-5]\d$/;
/** @param {Hands} hands */
export function studioDesk(hands) {
 const kitOf = async () => cleanKit(await hands.kit());
 const zoneOf = (/** @type {import('./brand.mjs').Kit} */ kit) => kit.rhythm.zone || 'UTC';
 const line = (/** @type {Post} */ post, /** @type {string} */ zone) => { const at = post.at ? placeIn(post.at, zone) : null; return { post: post.id, title: postName(post.content), status: post.status, day: at?.day ?? null, time: at?.time ?? null, pillar: post.content.pillar || null, format: post.content.format, channels: post.content.channels }; };
 const whole = (/** @type {Post} */ post, /** @type {import('./brand.mjs').Kit} */ kit) => {
  const { content } = post;
  return { ...line(post, zoneOf(kit)), title: content.title, caption: content.caption, ...(Object.keys(content.variants).length ? { captions: content.variants } : {}), offering: content.offering || null, link: content.link || null, notes: content.brief,
   slides: content.slides.map(({ t, media, ...slide }) => ({ layout: t, ...slide, photo: !!media })), revision: post.revision, ...(post.status === 'changes' && post.note ? { changesAsked: post.note } : {}), ...(post.status === 'published' ? { publishedAt: post.publishedAt, link: post.url, numbers: post.numbers } : {}), findings: checkPost(content, kit).map(findingLine) };
 };
 const find = async (/** @type {unknown} */ id) => { const posts = await hands.posts(); return posts ? posts.find(post => post.id === id) ?? 'missing' : 'unavailable'; };
 return {
  async brand() {
   const [kit, posts] = await Promise.all([kitOf(), hands.posts()]); if (!posts) return { error: 'unavailable' };
   const learned = whatWorks(posts, zoneOf(kit)), lines = [];
   for (const [name, groups] of /** @type {[string,import('./learn.mjs').Group[]][]} */ ([['pillar', learned.pillar], ['format', learned.format], ['time', learned.time]])) { const best = standout(groups); if (best) lines.push(`Best ${name}: ${best.key}, ${best.lift.toFixed(1)} times the usual post (${best.count} posts).`); }
   for (const { post, rate } of learned.best.slice(0, 3)) lines.push(`Did well: "${postName(post.content)}" (${post.content.pillar}, ${post.content.format}): ${rate.toFixed(1)} of every 100 people reached acted.`);
   return { brand: brandText(kit), timeZone: zoneOf(kit), pillars: kit.pillars.map(one => one.key), offerings: kit.offerings.map(one => one.key), channels: kit.rhythm.channels, formats: Object.keys(formats), slideLayouts: slideKinds, slideArts, whatWorked: lines };
  },
  /** @param {{from?:unknown,to?:unknown,status?:unknown}} asked */
  async list({ from, to, status }) {
   const [kit, posts] = await Promise.all([kitOf(), hands.posts()]); if (!posts) return { error: 'unavailable' };
   const rows = posts.map(post => line(post, zoneOf(kit))).filter(one => (typeof status !== 'string' || !status || one.status === status) && (typeof from !== 'string' || !day.test(from) || !one.day || one.day >= from) && (typeof to !== 'string' || !day.test(to) || !one.day || one.day <= to));
   return { posts: rows.slice(0, 200), ...(rows.length > 200 ? { more: rows.length - 200 } : {}) };
  },
  /** @param {unknown} id */
  async read(id) {
   const [kit, post] = await Promise.all([kitOf(), find(id)]); if (typeof post === 'string') return { error: post };
   return { ...whole(post, kit), said: await hands.notes(post.id) };
  },
  /** A post made or changed: only what is given changes. @param {string} id @param {any} given @param {boolean} fresh */
  async save(id, given, fresh) {
   if (!isUuid(id) || !given || typeof given !== 'object') return { error: 'invalid' };
   const [kit, held] = await Promise.all([kitOf(), find(id)]);
   if (held === 'unavailable' || held === 'missing' && !fresh) return { error: held };
   const was = typeof held === 'string' ? null : held, zone = zoneOf(kit), old = was?.content ?? cleanContent({ channels: kit.rhythm.channels.slice(0, 1) });
   if (was && Number.isInteger(given.revision) && given.revision !== was.revision) return { error: 'changed', ...whole(was, kit) };
   const channels = Array.isArray(given.channels) ? given.channels : old.channels;
   const next = cleanContent({ ...old, channels, ...pick(given, ['title', 'caption', 'format', 'pillar', 'offering', 'link']), ...(given.captions && typeof given.captions === 'object' ? { variants: { ...old.variants, ...given.captions } } : {}), ...(typeof given.notes === 'string' ? { brief: given.notes } : {}) });
   if (given.format === undefined && !formatsFor(next.channels).includes(next.format)) next.format = formatsFor(next.channels)[0];
   for (const [name, keys] of /** @type {const} */ ([['pillar', kit.pillars], ['offering', kit.offerings]])) if (next[name] && !keys.some(one => one.key === next[name])) return { error: 'invalid', why: `There is no ${name} "${given[name] ?? next[name]}". The ones there are: ${keys.map(one => one.key).join(', ') || 'none'}.` };
   if (Array.isArray(given.slides)) next.slides = cleanContent({ slides: given.slides.map((/** @type {any} */ slide, /** @type {number} */ at) => ({ ...slide, t: slide?.layout ?? slide?.t, media: slide?.photo === false ? '' : old.slides[at]?.media })) }).slides;
   else if (given.design !== false && (given.design === true || !old.slides.length || drawnFrom(old, kit) && (next.caption !== old.caption || next.format !== old.format || next.title !== old.title))) {
    const photo = old.slides.find(one => one.media)?.media;
    next.slides = next.caption.trim() ? designSlides(next, kit, was?.revision ?? 0) : next.slides;
    if (photo && next.slides[0]) next.slides[0] = { ...next.slides[0], t: 'photo', media: photo };
   }
   let at = was?.at ?? null;
   if (given.day === null || given.day === '') at = null;
   else if (given.day !== undefined || given.time !== undefined) {
    const place = at ? placeIn(at, zone) : null, on = given.day ?? place?.day, hour = given.time ?? place?.time ?? kit.rhythm.times[0];
    if (!day.test(String(on)) || !time.test(String(hour)) || Number.isNaN(Date.parse(`${on}T00:00:00Z`))) return { error: 'invalid', why: 'Give `day` as YYYY-MM-DD and `time` as HH:MM.' };
    at = instantOf(String(on), String(hour), zone);
   }
   const { post, error } = await hands.save(id, next, at, was?.revision ?? 0);
   return post ? { ...whole({ ...post, content: cleanContent(post.content) }, kit) } : { error: error ?? 'unavailable' };
  },
  /** A picture put on a post: on the slide named, else the first with none, else a slide of its own. @param {unknown} id @param {string} media @param {number|null} slide */
  async picture(id, media, slide) {
   const [kit, was] = await Promise.all([kitOf(), find(id)]); if (typeof was === 'string') return { error: was };
   const slides = [...was.content.slides], at = slide ?? slides.findIndex(one => !one.media);
   if (at >= 0 && slides[at]) slides[at] = { ...slides[at], t: slides[at].t === 'split' ? 'split' : 'photo', media };
   else slides.push({ t: 'photo', kicker: '', title: '', body: '', items: [], art: 'none', ground: 0, media });
   const { post, error } = await hands.save(was.id, cleanContent({ ...was.content, slides }), was.at, was.revision);
   return post ? whole({ ...post, content: cleanContent(post.content) }, kit) : { error: error ?? 'unavailable' };
  },
  /** Sent for a person to approve. A post with something to fix is not sent: it would only come back. @param {unknown} id @param {unknown} note */
  async send(id, note) {
   const [kit, was] = await Promise.all([kitOf(), find(id)]); if (typeof was === 'string') return { error: was };
   const fixes = checkPost(was.content, kit).filter(one => one.level === 'fix').map(findingLine);
   if (fixes.length) return { error: 'findings', findings: fixes };
   const { post, error } = await hands.act(was.id, 'send', typeof note === 'string' && note.trim() ? note.trim().slice(0, 4000) : null);
   return post ? { post: post.id, status: post.status } : { error: error ?? 'unavailable' };
  },
  /** @param {unknown} id @param {unknown} note */
  async note(id, note) {
   if (!isUuid(id) || typeof note !== 'string' || !note.trim()) return { error: 'invalid' };
   const { post, error } = await hands.act(/** @type {string} */ (id), 'note', note.trim().slice(0, 4000));
   return post ? { post: post.id, noted: true } : { error: error ?? 'unavailable' };
  },
  /** @param {unknown} id @param {any} numbers */
  async numbers(id, numbers) {
   const kept = Object.fromEntries(countNames.flatMap(name => Number.isFinite(numbers?.[name]) && numbers[name] >= 0 ? [[name, Math.round(numbers[name])]] : []));
   if (!isUuid(id) || !Object.keys(kept).length) return { error: 'invalid', why: `Give at least one of: ${countNames.join(', ')}.` };
   const { post, error } = await hands.count(/** @type {string} */ (id), kept);
   return post ? { post: post.id, numbers: post.numbers } : { error: error ?? 'unavailable' };
  },
 };
}
const pick = (/** @type {any} */ from, /** @type {string[]} */ names) => Object.fromEntries(names.flatMap(name => from[name] === undefined ? [] : [[name, from[name] ?? '']]));
/** The words of a post on one channel, for whoever reads it aloud. */
export { captionFor };
/** What the database refused, as the desk names it. @param {{code?:string,message?:string}|null} error */
export const deskError = error => !error ? undefined : error.code === '40001' ? 'changed' : error.code === '42501' ? 'missing' : error.code === '22023' ? error.message || 'invalid' : 'unavailable';
