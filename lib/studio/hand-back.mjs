import { createHash } from 'node:crypto';
import en from '../messages/studio.en.json' with { type: 'json' };
import { makeCompanyCard } from '../company-board-cards.mjs';
import { postName } from './posts.mjs';

// A post sent back to the Agent that wrote it (lab): a person asks for changes in the Studio, and the Agent whose words
// they are gets one Task on the Kanban board naming the post and what was asked, so the change is started without anybody
// writing a second message. A person's own words come back to the person alone. The post's state never waits on this.

/** The Agent whose words a post holds: the last hand that wrote them, when that hand is an Agent's. @param {{kind:string,agent:string|null}[]} history newest first */
export const writerOf = history => history.find(one => one.kind === 'made' || one.kind === 'edited')?.agent ?? null;
/** The Task's key: the same post sent back at the same revision is the same Task. @param {string} post @param {number} revision */
const keyFor = (post, revision) => { const hex = createHash('sha256').update(`studio-back:${post}:${revision}`).digest('hex'); return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`; };
/**
 * @param {any} db the person's own session @param {{company:string,person:string,post:any,note:string}} asked
 * @returns {Promise<string|null>} the Agent the Task went to, or null
 */
export async function handBack(db, { company, person, post, note }, make = makeCompanyCard) {
 try {
  const { data, error } = await db.rpc('post_history', { c: company, post: post.id });
  const agent = error ? null : writerOf(data ?? []); if (!agent) return null;
  const words = /** @type {Record<string,string>} */ (en), name = postName(post.content) || post.id;
  const said = (/** @type {string} */ key) => words[key].replace('{0}', () => name).replace('{1}', () => post.id).replace('{2}', () => note);
  const made = await make(db, { company, person, key: keyFor(post.id, post.revision), title: said('backTaskTitle').slice(0, 300), description: said('backTaskBody'), assignee: `agent:${agent}`, priority: 1 });
  return made.state === 'made' ? agent : null;
 } catch { return null; }
}
