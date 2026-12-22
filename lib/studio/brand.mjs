// The Brand (lab): how a Company sounds, looks and plans, in one kit every post is made from. GLOSSARY.md has named
// Voice, Content rule, Pillar, Offering, Key date and Brand check since the start with nothing behind them; this is that
// kit, kept by gtmworks (it is the Company's own marketing record, not an Agent's memory) and written for the Agents as
// one shared Skill (lib/studio/brand-skill.mjs), so a person and an Agent work from the same page.
//
// The kit is one JSON value, cleaned here on every way in: a field that is not what it should be takes its default, a
// list is cut to its length and a text to its own, so nothing a page, an Agent or an old version sends can break a screen.

/** @typedef {{ink:string,paper:string,accent:string,second:string}} Palette */
/** @typedef {{avoid:string,use:string}} WordRule */
/** @typedef {{key:string,name:string,share:number,colour:string}} Pillar */
/** @typedef {{key:string,name:string,line:string}} Offering */
/** @typedef {{date:string,name:string}} KeyDate */
/** @typedef {{prices:boolean,promises:boolean,call:boolean,hashtags:number,emoji:number,shouting:boolean}} Rules */
/** @typedef {{perWeek:number,days:number[],times:string[],channels:string[],weekStart:number,zone:string}} Rhythm */
/** @typedef {{tone:string,dialect:string,audience:string,examples:string[],calls:string[],hashtags:string[],words:WordRule[],never:string[],rules:Rules,palette:Palette,face:string,pillars:Pillar[],offerings:Offering[],dates:KeyDate[],rhythm:Rhythm}} Kit */

export const channels = ['instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'email', 'blog'];
export const faces = ['modern', 'editorial', 'poster', 'arabic'];
export const pillarColours = ['#F2A65A', '#5EC2B7', '#8EA7FF', '#F07A8C', '#B48BF2', '#9CCB6B', '#E8C547', '#6FB7E9'];

/** @type {Kit} */
export const plainKit = {
 tone: '', dialect: '', audience: '', examples: [], calls: [], hashtags: [], words: [], never: [],
 rules: { prices: false, promises: true, call: true, hashtags: 5, emoji: 3, shouting: true },
 palette: { ink: '#16201D', paper: '#F4EFE6', accent: '#1F6F5C', second: '#E9A23B' },
 face: 'modern',
 pillars: [
  { key: 'teach', name: 'Teach', share: 40, colour: pillarColours[1] },
  { key: 'story', name: 'Stories', share: 30, colour: pillarColours[2] },
  { key: 'offer', name: 'Offers', share: 30, colour: pillarColours[0] },
 ],
 offerings: [], dates: [],
 rhythm: { perWeek: 4, days: [1, 2, 3, 4, 5], times: ['10:00', '18:30'], channels: ['instagram', 'facebook'], weekStart: 1, zone: '' },
};

const text = (/** @type {unknown} */ value, /** @type {number} */ most) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim().slice(0, most) : '';
const line = (/** @type {unknown} */ value, /** @type {number} */ most) => text(value, most * 2).replace(/\s+/g, ' ').slice(0, most).trim();
const list = (/** @type {unknown} */ value, /** @type {number} */ most) => Array.isArray(value) ? value.slice(0, most) : [];
const texts = (/** @type {unknown} */ value, /** @type {number} */ most, /** @type {number} */ long) => [...new Set(list(value, most).map(one => text(one, long)).filter(Boolean))];
const whole = (/** @type {unknown} */ value, /** @type {number} */ least, /** @type {number} */ most, /** @type {number} */ other) => { const n = Math.round(Number(value)); return Number.isFinite(n) && value !== null && value !== '' ? Math.min(most, Math.max(least, n)) : other; };
const flag = (/** @type {unknown} */ value, /** @type {boolean} */ other) => typeof value === 'boolean' ? value : other;
const hex = (/** @type {unknown} */ value, /** @type {string} */ other) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toUpperCase() : other;
const record = (/** @type {unknown} */ value) => /** @type {Record<string, any>} */ (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/** A name's own short key: its letters and digits, any script, so an Arabic pillar has one too. @param {string} name */
export const keyOf = name => name.normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
/** Each entry with a key of its own: the one it came with, or one made from its name. @template {{key?:string,name:string}} T @param {T[]} entries */
function keyed(entries) {
 const taken = new Set();
 return entries.map(entry => {
  const base = keyOf(String(entry.key || entry.name)) || 'item';
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
  taken.add(key);
  return { ...entry, key };
 });
}
/** Shares that add to 100, each as near as whole numbers let it be to what was asked. @param {number[]} shares */
export function wholeShares(shares) {
 if (!shares.length) return [];
 const total = shares.reduce((sum, share) => sum + share, 0);
 const exact = shares.map(share => total > 0 ? share * 100 / total : 100 / shares.length);
 const kept = exact.map(Math.floor);
 let left = 100 - kept.reduce((sum, share) => sum + share, 0);
 for (const { at } of exact.map((share, at) => ({ at, part: share - Math.floor(share) })).sort((a, b) => b.part - a.part)) { if (left-- <= 0) break; kept[at]++; }
 return kept;
}

/** A kit as it is kept, from anything. @param {unknown} value @returns {Kit} */
export function cleanKit(value) {
 const kit = record(value), rules = record(kit.rules), palette = record(kit.palette), rhythm = record(kit.rhythm), base = plainKit;
 const pillars = Array.isArray(kit.pillars)
  ? keyed(list(kit.pillars, 8).map(record).map((one, at) => ({ key: String(one.key ?? ''), name: line(one.name, 40), share: whole(one.share, 0, 100, 0), colour: hex(one.colour, pillarColours[at % pillarColours.length]) })).filter(one => one.name))
  : base.pillars;
 const shares = wholeShares(pillars.map(one => one.share));
 const times = [...new Set(list(rhythm.times, 6).filter(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))].sort();
 const days = [...new Set(list(rhythm.days, 7).map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort();
 const on = [...new Set(list(rhythm.channels, channels.length).filter(channel => channels.includes(channel)))];
 return {
  tone: text(kit.tone, 1500), dialect: line(kit.dialect, 120), audience: text(kit.audience, 1000),
  examples: texts(kit.examples, 6, 1500), calls: texts(kit.calls, 8, 160),
  hashtags: [...new Set(list(kit.hashtags, 20).map(tag => line(tag, 60).replace(/^#+/, '').replace(/\s+/g, '')).filter(Boolean))],
  words: list(kit.words, 60).map(record).map(one => ({ avoid: line(one.avoid, 60), use: line(one.use, 60) })).filter(one => one.avoid),
  never: texts(kit.never, 12, 240),
  rules: { prices: flag(rules.prices, base.rules.prices), promises: flag(rules.promises, base.rules.promises), call: flag(rules.call, base.rules.call),
   hashtags: whole(rules.hashtags, 0, 30, base.rules.hashtags), emoji: whole(rules.emoji, 0, 30, base.rules.emoji), shouting: flag(rules.shouting, base.rules.shouting) },
  palette: { ink: hex(palette.ink, base.palette.ink), paper: hex(palette.paper, base.palette.paper), accent: hex(palette.accent, base.palette.accent), second: hex(palette.second, base.palette.second) },
  face: faces.includes(kit.face) ? kit.face : base.face,
  pillars: pillars.map((one, at) => ({ ...one, share: shares[at] })),
  offerings: keyed(list(kit.offerings, 30).map(record).map(one => ({ key: String(one.key ?? ''), name: line(one.name, 80), line: line(one.line, 240) })).filter(one => one.name)),
  dates: list(kit.dates, 60).map(record).map(one => ({ date: String(one.date ?? ''), name: line(one.name, 80) })).filter(one => one.name && /^\d{4}-\d{2}-\d{2}$/.test(one.date) && !Number.isNaN(Date.parse(one.date))).sort((a, b) => a.date.localeCompare(b.date)),
  rhythm: { perWeek: whole(rhythm.perWeek, 1, 21, base.rhythm.perWeek), days: days.length ? days : base.rhythm.days, times: times.length ? times : base.rhythm.times,
   channels: on.length ? on : base.rhythm.channels, weekStart: [0, 1, 6].includes(rhythm.weekStart) ? rhythm.weekStart : base.rhythm.weekStart, zone: zoneOf(rhythm.zone) },
 };
}
/** A time zone this machine knows, or none. @param {unknown} zone */
function zoneOf(zone) {
 if (typeof zone !== 'string' || !zone || zone.length > 60) return '';
 try { new Intl.DateTimeFormat('en', { timeZone: zone }); return zone; } catch { return ''; }
}

// ---- colour, for what is drawn on the palette ----
/** @param {string} colour */
const channelsOf = colour => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16) / 255);
/** A colour's luminance as WCAG counts it. @param {string} colour */
export const luminance = colour => { const [r, g, b] = channelsOf(colour).map(part => part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** The contrast of two colours, 1 to 21. @param {string} a @param {string} b */
export const contrast = (a, b) => { const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };
/** The palette's own ink or paper, whichever reads better on a ground; plain black or white when neither reaches 4.5.
 * @param {string} ground @param {Palette} palette */
export function inkOn(ground, palette) {
 const best = [palette.ink, palette.paper].sort((a, b) => contrast(b, ground) - contrast(a, ground))[0];
 return contrast(best, ground) >= 4.5 ? best : contrast('#FFFFFF', ground) >= contrast('#000000', ground) ? '#FFFFFF' : '#000000';
}
