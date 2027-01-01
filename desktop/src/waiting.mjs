// @ts-check

// What waits on the person in every install (#5797), from what each one last said. Kept in memory alone: an install says it
// again at every start, and nothing of a Company is written on this computer. No Electron here: ask-waiting.mjs asks.

/** @typedef {import('./address.mjs').CompanyWaiting['things'][number] & { stale?: true }} Thing `stale`: from an earlier answer */
/** @typedef {Omit<import('./address.mjs').CompanyWaiting, 'things'> & { things: Thing[], stale?: true }} Company `stale`: some of it could not be read */
/** @typedef {{ state: 'read' | 'signedOut' | 'noAnswer' | 'behind', person: string | null, companies: Company[], known: Set<string> | null }} Held `known` is null until an answer was read: what waits then is no news */
/** @typedef {{ install: string, key: string, company: string, who: string, what: string, since: string, address: string, stale: boolean }} Line */

const keysOf = (/** @type {Company[]} */ companies) => companies.flatMap(({ company, things }) => things.map(({ key }) => `${company} ${key}`));

/**
 * What is held of an install after it answered, and the keys (of `known`) of what was not there before.
 * @param {Held | undefined} before @param {import('./ask-waiting.mjs').Waits} said
 * @returns {{ held: Held, fresh: string[] }}
 */
export function heard(before, said) {
  // Someone signed out is told nothing more of what waits on them; one that does not answer keeps what it last said.
  if (said.state !== 'read') return { held: { ...said.state === 'noAnswer' && before ? before : { person: null, companies: [], known: null }, state: said.state }, fresh: [] };
  const same = before?.person === said.person ? before : undefined;
  const stale = /** @type {const} */ (true);
  // Of a Company read in part, what was read is as it stands now, and what was there before and is not in it may still wait.
  const companies = said.companies.map(one => {
    if (one.count !== null) return one;
    const read = new Set(one.things.map(({ key }) => key)), earlier = same?.companies.find(({ company }) => company === one.company)?.things ?? [];
    return { ...one, stale, things: [...one.things, ...earlier.filter(({ key }) => !read.has(key)).map(thing => ({ ...thing, stale }))] };
  });
  const known = same?.known, keys = keysOf(companies);
  return { held: { state: 'read', person: said.person, companies, known: new Set(keys) }, fresh: known ? keys.filter(key => !known.has(key)) : [] };
}

/** How many things wait in an install, as it last said. @param {Held | undefined} held */
export const countOf = held => held?.companies.reduce((sum, { things }) => sum + things.length, 0) ?? 0;

/** Every thing that waits, the oldest first. @param {[string, Held | undefined][]} installs @returns {Line[]} */
export const linesOf = installs => installs.flatMap(([install, held]) => (held?.companies ?? []).flatMap(({ name, company, things }) =>
  things.map(thing => ({ ...thing, key: `${install} ${company} ${thing.key}`, install, company: name, stale: held?.state === 'noAnswer' || thing.stale === true }))))
  .sort((one, other) => Date.parse(one.since) - Date.parse(other.since));
