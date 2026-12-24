// The database's REST layer answers 1,000 rows at most (supabase/config.toml max_rows), and a list cut there is no error:
// it reads as the whole list. A list that may hold more is read here, a page at a time, to its end.
// tests/read-whole.test.mjs refuses a read of such a table that names no limit and does not come through here.
export const restRows = 1000;

/**
 * Every row of a list, answered as one read is: `{data,error}`, no rows when a page was refused, so a part of a list is
 * never taken for all of it. The query is made again for each page and orders its rows by something no two of them share:
 * rows that tie may change places between two pages, and one would be read twice and another never.
 * @template Row
 * @param {() => {range:(from:number,to:number)=>PromiseLike<{data:Row[]|null,error:any}>}} query a fresh query, ordered
 * @param {number} [page]
 * @returns {Promise<{data:Row[],error:null}|{data:null,error:any}>}
 */
export async function readWhole(query, page = restRows) {
 /** @type {Row[]} */
 const all = [];
 for (let from = 0; ; from += page) {
  const { data, error } = await query().range(from, from + page - 1);
  if (error) return { data: null, error };
  all.push(...(data ?? []));
  if ((data ?? []).length < page) return { data: all, error: null };
 }
}

// A read names its rows in the address it asks, and the gateway takes 8 KB of it: some 215 ids. A longer one is refused whole.
const idsAtOnce = 100;
/**
 * The rows many ids name, asked for a part at a time; one part refused is no answer, as in `readWhole`.
 * @template Row
 * @param {string[]} ids @param {(part:string[]) => PromiseLike<{data:Row[]|null,error:any}>} query @param {number} [part]
 * @returns {Promise<{data:Row[],error:null}|{data:null,error:any}>}
 */
export async function readByIds(ids, query, part = idsAtOnce) {
 /** @type {Row[]} */
 const all = [];
 for (let from = 0; from < ids.length; from += part) {
  const { data, error } = await query(ids.slice(from, from + part));
  if (error) return { data: null, error };
  all.push(...(data ?? []));
 }
 return { data: all, error: null };
}
