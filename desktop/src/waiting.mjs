// @ts-check

// What waits on the person in every install (#5797), from what each one last said. Kept in memory alone: an install says it
// again at every start, and nothing of a Company is written on this computer. No Electron here: ask-waiting.mjs asks.

/** @typedef {import('./address.mjs').CompanyWaiting['things'][number] & { stale?: true }} Thing `stale`: from an earlier answer */
/** @typedef {Omit<import('./address.mjs').CompanyWaiting, 'things'> & { things: Thing[] }} Company */
/** @typedef {{ state: 'read' | 'signedOut' | 'noAnswer' | 'behind', person: string | null, companies: Company[], known: Set<string> | null, whole?: Set<string>, from?: number }} Held
 * `known` is null until an answer was read: what waits then is no news. `whole` are the Companies read whole since `from`, when that was. */
/** @typedef {{ install: string, key: string, company: string, who: string, what: string, since: string, address: string, stale: boolean }} Line */

const keysOf = (/** @type {Company[]} */ companies) => companies.flatMap(({ company, things }) => things.map(({ key }) => `${company} ${key}`));

/** Which part of an install's answer a thing is of (lib/waiting-everywhere.ts). */
const partOf = (/** @type {string} */ key) => key.startsWith('task:') ? 'tasks' : 'rows';

/**
 * What is held of an install after it answered, and the keys (of `known`) of what was not there before.
 * @param {Held | undefined} before @param {import('./ask-waiting.mjs').Waits} said @param {number} [now]
 * @returns {{ held: Held, fresh: string[] }}
 */
export function heard(before, said, now = Date.now()) {
  // Someone signed out is told nothing more of what waits on them; one that does not answer keeps what it last said.
  if (said.state !== 'read') return { held: { ...said.state === 'noAnswer' && before ? before : { person: null, companies: [], known: null }, state: said.state }, fresh: [] };
  const same = before?.person === said.person ? before : undefined;
  const stale = /** @type {const} */ (true);
  // Of a Company read in part, what was read is as it stands now, and what was there before of the part that was not may still wait.
  const companies = said.companies.map(one => {
    if (one.count !== null) return one;
    const earlier = same?.companies.find(({ company }) => company === one.company)?.things ?? [];
    return { ...one, things: [...one.things, ...earlier.filter(({ key }) => one.unread.includes(partOf(key))).map(thing => ({ ...thing, stale }))] };
  });
  const known = same?.known, from = same?.from ?? now, whole = new Set(same?.whole);
  // In a Company not read whole yet, what was there before this person's first answer is no news when it is read at last.
  const fresh = known ? companies.flatMap(one => keysOf([{ ...one, things: one.things.filter(({ since }) => whole.has(one.company) || Date.parse(since) > from) }])).filter(key => !known.has(key)) : [];
  for (const { company, count } of companies) if (count !== null) whole.add(company);
  return { held: { state: 'read', person: said.person, companies, known: new Set(keysOf(companies)), whole, from }, fresh };
}

/** How many things wait in an install, as it last said. @param {Held | undefined} held */
export const countOf = held => held?.companies.reduce((sum, { things }) => sum + things.length, 0) ?? 0;

/** Every thing that waits, the oldest first. @param {[string, Held | undefined][]} installs @returns {Line[]} */
export const linesOf = installs => installs.flatMap(([install, held]) => (held?.companies ?? []).flatMap(({ name, company, things }) =>
  things.map(thing => ({ ...thing, key: `${install} ${company} ${thing.key}`, install, company: name, stale: held?.state === 'noAnswer' || thing.stale === true }))))
  .sort((one, other) => Date.parse(one.since) - Date.parse(other.since));
