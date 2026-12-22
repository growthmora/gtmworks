// @ts-check
import { isLate, dayAfter, placeIn, weekday } from './studio/posts.mjs';
// What Today shows (lab), worked out from the posts, the board's Tasks and the rows that wait: what the reader must
// decide, the most pressing first, and the seven days ahead with the ones left empty. The posts' part says what
// public.posts_waiting says, from the posts the browser holds, so a decision leaves the deck in the same frame.
/** @typedef {import('./studio/posts.mjs').Post} Post */
/** @typedef {{me:string,manage:boolean,canWrite:boolean}} Reader */
/** @typedef {{id:string,title:string,symbol:{kind:string}|null,createdAt?:number|null,stoppedAt?:number|null,agent:{id:string,name:string}|null,board?:{slug:string,name:string}|null}} Task */
/** @typedef {{kind:string,id:number,title:string,body:string,asked_by:string,conversation_id:string|null,created_at:string,post_id?:string|null}} Row */
/** @typedef {{key:string,kind:'due'|'review'|'changes',post:Post}|{key:string,kind:'task',ask:'review'|'question'|'failed',task:Task}|{key:string,kind:'row',row:Row}} Decision */

/** What a post waits on this reader for, or null. @param {Post & {archived?:unknown}} post @param {Reader} reader @param {number} now @returns {'due'|'review'|'changes'|null} */
export function postAsks(post, { me, manage, canWrite }, now) {
 if (post.archived) return null;
 if (post.status === 'review') return manage ? 'review' : null;
 if (post.status === 'changes') return canWrite && !post.agent && post.person === me ? 'changes' : null;
 return post.status === 'approved' && canWrite && isLate(post, now) ? 'due' : null;
}

/**
 * The deck: every decision that waits on the reader, the most pressing first. A post is as pressing as its day is near;
 * a Task holds its Agent up now, so it goes ahead of any post more than two days off. What the reader put aside is last,
 * in the order they did.
 * @param {{posts:Post[],tasks:Task[],rows:Row[],reader:Reader,now:number,later?:string[]}} given @returns {Decision[]}
 */
export function deckOf({ posts, tasks, rows, reader, now, later = [] }) {
 const day = 86400000;
 /** @type {{at:number,made:number,one:Decision}[]} */
 const found = [];
 for (const post of posts) {
  const kind = postAsks(post, reader, now); if (!kind) continue;
  found.push({ at: post.at ? Date.parse(post.at) : now + 60 * day, made: Date.parse(post.created), one: { key: `post:${post.id}`, kind, post } });
 }
 for (const task of tasks) {
  const ask = task.symbol?.kind; if (ask !== 'review' && ask !== 'question' && ask !== 'failed') continue;
  found.push({ at: now + 2 * day, made: (task.stoppedAt ?? task.createdAt ?? 0) * 1000, one: { key: `task:${task.board?.slug ?? ''}:${task.id}`, kind: 'task', ask, task } });
 }
 for (const row of rows) if (!row.post_id) found.push({ at: now + 2 * day, made: Date.parse(row.created_at), one: { key: `row:${row.kind}:${row.id}`, kind: 'row', row } });
 const aside = (/** @type {Decision} */ one) => later.lastIndexOf(one.key);
 return found.sort((a, b) => aside(a.one) - aside(b.one) || a.at - b.at || a.made - b.made).map(({ one }) => one);
}

/**
 * The seven days from today: each with its posts in order, and `gap` when the Company's rhythm posts that day and nothing
 * is on it yet.
 * @param {(Post & {archived?:unknown})[]} posts @param {{days:number[]}} rhythm @param {number} now @param {string} zone
 */
export function weekAhead(posts, rhythm, now, zone) {
 const today = placeIn(now, zone).day;
 const held = posts.flatMap(post => !post.archived && post.at ? [{ post, ...placeIn(post.at, zone) }] : []).sort((a, b) => a.time < b.time ? -1 : a.time > b.time ? 1 : 0);
 return Array.from({ length: 7 }, (_, by) => { const day = dayAfter(today, by), its = held.filter(one => one.day === day); return { day, posts: its, gap: !its.length && rhythm.days.includes(weekday(day)) }; });
}

/** The next post to go out: the soonest not published yet, from now on. @template {Post & {archived?:unknown}} P @param {P[]} posts @param {number} now @returns {P|null} */
export const nextOut = (posts, now) => posts.filter(post => !post.archived && post.at && post.status !== 'published' && post.status !== 'idea' && Date.parse(post.at) >= now).sort((a, b) => Date.parse(/** @type {string} */(a.at)) - Date.parse(/** @type {string} */(b.at)))[0] ?? null;

/** The part of the day a greeting names. @param {number} now @param {string} zone @returns {'morning'|'afternoon'|'evening'} */
export const greeting = (now, zone) => { const hour = Number(placeIn(now, zone).time.slice(0, 2)); return hour >= 4 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'afternoon' : 'evening'; };

/** How far off an instant is, in the largest whole unit that says it. @param {string} at @param {number} now @returns {[number,'minute'|'hour'|'day']} */
export function awayFrom(at, now) {
 const minutes = Math.round((Date.parse(at) - now) / 60000), hours = Math.round(minutes / 60);
 return Math.abs(minutes) < 60 ? [minutes, 'minute'] : Math.abs(hours) < 36 ? [hours, 'hour'] : [Math.round(hours / 24), 'day'];
}
