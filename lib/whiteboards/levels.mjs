import { searchFold } from '../arabic-search.mjs';
import { lineDirection, parseDescription, parseInline } from '../card-description.mjs';

// What a node of the mind map is for (#5239): a Goal, a Strategy, a Decision or Work, or none of them. The first three are there
// to be read for good, and Work is what somebody can hand in. The level is the one word kept on the node: its summary and
// its parts are read out of its details, each part a heading there in English or in Arabic.
/** @typedef {'goal'|'strategy'|'decision'|'work'} Level @typedef {{part:string,heading:string}} Missing */
/** The levels, from the one everything stands under. @type {readonly Level[]} */
export const levels = ['goal', 'strategy', 'decision', 'work'];
/** What each is called in a list that is written or read as text. @type {Record<Level,string>} */
const levelNames = { goal: 'Goal', strategy: 'Strategy', decision: 'Decision', work: 'Work' };
/** Each part's name in both languages. @type {Record<string,{en:string,ar:string}>} */
const headings = {
 why: { en: 'Why', ar: 'ليه' }, numbers: { en: 'The numbers', ar: 'الأرقام' }, not: { en: 'What we will not do', ar: 'مش هنعمل إيه' },
 will: { en: 'What we will do', ar: 'هنعمل إيه' }, evidence: { en: 'Evidence', ar: 'الدليل' }, alternatives: { en: 'Alternatives', ar: 'البدايل' }, measure: { en: 'Measure', ar: 'المقياس' },
 change: { en: 'What would change our mind', ar: 'إمتى نغيّر رأينا' }, asked: { en: 'What is asked', ar: 'المطلوب' }, done: { en: 'Done when', ar: 'يخلص لما' },
};
/** Other names a part is known by, as Agents write them: read, never offered or written (#5462). @type {Record<string,readonly string[]>} */
const otherNames = { alternatives: ['Alternatives considered'] };
/** What the details of each level hold. @type {Record<Level,readonly string[]>} */
const parts = { goal: ['why', 'numbers', 'not'], strategy: ['why', 'will', 'evidence', 'alternatives', 'measure'], decision: ['why', 'evidence', 'alternatives', 'change'], work: ['asked', 'done'] };

/** One of the levels, by its word in any case; null for anything else. @param {unknown} value @returns {Level|null} */
export const levelOf = value => { const word = typeof value === 'string' ? value.trim().toLowerCase() : ''; return levels.find(level => level === word) ?? null; };
/** The word of a node's level, as an Agent and a Task are told it: none, no word. @param {unknown} value @returns {string} */
export const levelName = value => { const level = levelOf(value); return level ? levelNames[level] : ''; };
/** A title that begins with a level in brackets, [Goal] and the rest, without it; one that is nothing else keeps it. @param {string} title @returns {{title:string,level?:Level}} */
export function levelled(title) {
 const found = title.match(/^\s*\[(\w+)\](?:\s*:\s*|\s+)(?=\S)/); const level = levelOf(found?.[1]); return found && level ? { title: title.slice(found[0].length), level } : { title };
}

/** @param {import('../card-description.mjs').Inline[]} inline @returns {string} */
const plain = inline => inline.map(one => one.t === 'text' || one.t === 'code' ? one.v : one.t === 'br' ? ' ' : plain(one.in)).join('');
/** A node in one or two sentences: the first paragraph of its details, before any heading, without Markdown's marks. @param {unknown} note @returns {string} */
export function summaryOf(note) {
 const first = parseDescription(typeof note === 'string' ? note : '').find(block => block.t === 'p' || block.t === 'h1' || block.t === 'h2');
 return first?.t === 'p' ? plain(parseInline(first.x)).replace(/(^|[\s(])(__?)(\S(?:[^_]*\S)?)\2(?=$|[\s).,;:!?،؛؟])/g, '$1$3').replace(/\s+/g, ' ').trim() : '';
}

/** A heading as it is compared: no marks, no colon, and Arabic letters written either way are the same. @param {string} words */
const named = words => searchFold(plain(parseInline(words))).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const partOf = new Map(Object.entries(headings).flatMap(([part, { en, ar }]) => [en, ar, ...otherNames[part] ?? []].map(name => /** @type {const} */([named(name), part]))));
/** Which of the levels' parts a heading's words name, in either language; null for words of its own. @param {string} words @returns {string|null} */
export const partNamed = words => partOf.get(named(words)) ?? null;
/** @typedef {{at:number,size:number,words:string,name:string,part:string|null}} Heading `at`: its line; `name`: its words as they are compared; `part`: the part of a level it names */
const fence = /^\s*```/; const fenceEnd = /^\s*```\s*$/;
/** Details line by line, with their headings, those inside code left out, and which lines are a fence of code. `open`: they end inside code nobody closed.
 * @param {string} note @returns {{lines:string[],heads:Heading[],fences:Set<number>,open:boolean}} */
export function headsIn(note) {
 const lines = note.split('\n'); /** @type {Heading[]} */ const heads = []; /** @type {Set<number>} */ const fences = new Set(); let code = false;
 lines.forEach((line, at) => {
  if ((code ? fenceEnd : fence).test(line)) { code = !code; fences.add(at); return; }
  const head = code ? null : line.match(/^\s{0,3}(#{1,6})\s+(.*)$/); if (head) heads.push({ at, size: head[1].length, words: head[2].trim(), name: named(head[2]), part: partNamed(head[2]) });
 });
 return { lines, heads, fences, open: code };
}
/** The line what stands under a heading ends before: that of the next part of its level, or of the next heading as large. @param {Level|null} level @param {ReturnType<typeof headsIn>} of @param {Heading} head */
export const underEnds = (level, { lines, heads }, head) => heads.find(one => one.at > head.at && (one.size <= head.size || isPart(level, one)))?.at ?? lines.length;
/** Whether a heading is one of its level's own parts. @param {Level|null} level @param {Heading} head */
export const isPart = (level, { part }) => Boolean(level && part && parts[level].includes(part));
/** The parts of a level, in their order. @param {Level|null} level @returns {readonly string[]} */
export const partsOf = level => level ? parts[level] : [];
/** The parts' headings in the details, each with where its line ends and whether anything is written under it. @param {Level} level @param {string} note
 * @returns {{part:string,end:number,written:boolean}[] & {open?:boolean}} `open`: they end inside code nobody closed */
function partsIn(level, note) {
 const all = headsIn(note); const { lines, heads, fences } = all; const titles = new Set(heads.map(head => head.at));
 /** @type {{part:string,end:number,written:boolean}[] & {open?:boolean}} */ const found = heads.filter(head => isPart(level, head)).map(head => ({
  part: /** @type {string} */(head.part), end: lines.slice(0, head.at + 1).join('\n').length,
  written: lines.slice(head.at + 1, underEnds(level, all, head)).some((line, at) => !titles.has(head.at + 1 + at) && !fences.has(head.at + 1 + at) && /[\p{L}\p{N}]/u.test(line)),
 }));
 found.open = all.open; return found;
}
/** A part's heading in the language a title is written in. @param {string} part @param {string} title */
export const headingOf = (part, title) => headings[part][lineDirection(title) === 'rtl' ? 'ar' : 'en'];

/** The parts of its level a node's details do not have yet: no heading, or one with nothing under it. Told, never asked for.
 * @param {unknown} level @param {unknown} note @param {string} title @returns {Missing[]} */
export function missingOf(level, note, title) {
 const of = levelOf(level); if (!of) return []; const written = new Set(partsIn(of, typeof note === 'string' ? note : '').filter(one => one.written).map(one => one.part));
 return parts[of].filter(part => !written.has(part)).map(part => ({ part, heading: headingOf(part, title) }));
}
/** Details with a place to write one of the parts: `at`, under its heading, which is put at the end unless it is there already.
 * @param {string} note @param {Level} level @param {string} part @param {string} title @returns {{text:string,at:number}} */
export function underPart(note, level, part, title) {
 const found = partsIn(level, note); const there = found.find(one => one.part === part);
 if (!there) { const text = `${note.trim() ? `${note.trimEnd()}${found.open ? '\n```' : ''}\n\n` : ''}## ${headingOf(part, title)}\n`; return { text, at: text.length }; }
 // An empty line of its own, where the next heading follows at once.
 const rest = note.slice(there.end); return { text: `${note.slice(0, there.end)}${rest.startsWith('\n\n') || rest === '\n' ? rest : `\n${rest}`}`, at: there.end + 1 };
}
