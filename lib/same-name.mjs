import { sameName } from './business-lines-skill.mjs';
import { readByIds } from './read-whole.mjs';
import { compareNames } from './arabic-search.mjs';

// Two people of one name, told apart (a Company of 60 has two of "Ahmed Hassan", and three of the same name in Arabic): each list a
// person is chosen from, or acted on in, showed the same line twice, so a Member could be removed, or a log read, for the
// other one. Where a list holds a name more than once, each of its people who chose a username on Your profile is named
// with it, "Ahmed Hassan @ahmed_h": theirs alone in the install, and written to be seen. A name nobody shares is left as it
// is, and so is one whose person has no username: nothing else gtmworks may show tells them apart.
//
// Only what a list shows is named so. A name kept with what a person wrote, or looked up by, stays the person's own.
/** @template {{name:string,username?:string|null}} P @param {P[]} people @returns {P[]} */
export function toldApart(people) {
 /** @type {Map<string,number>} */ const times=new Map();
 for(const {name} of people) times.set(sameName(name),(times.get(sameName(name))??0)+1);
 // The username keeps its own direction after an Arabic name.
 return people.map(one=>one.username&&one.name&&(times.get(sameName(one.name))??0)>1?{...one,name:`${one.name} \u2066@${one.username}\u2069`}:one);
}

/** The rows of a read of the Members (`people(name,username)`), each named so; no row carries the username itself.
 * @template {{people?:unknown}} R @param {R[]} rows @returns {R[]} */
export function membersToldApart(rows) {
 const of=(/** @type {R} */ row)=>/** @type {{name?:string|null,username?:string|null}|null} */(Array.isArray(row.people)?row.people[0]:row.people)??null;
 const named=toldApart(rows.map(row=>({name:of(row)?.name??'',username:of(row)?.username})));
 return rows.map((row,at)=>{ const own=of(row); if(!own) return row; const people={...own,name:own.name==null?null:named[at].name}; delete people.username; return {...row,people}; });
}

/** The same for a list read without usernames: those of the people who share a name are read, and nothing when none does.
 * @template {{id:string,name:string}} P @param {any} db the reader's own session @param {P[]} people @returns {Promise<P[]>} */
export async function readToldApart(db,people) {
 /** @type {Map<string,string[]>} */ const by=new Map();
 for(const {id,name} of people) by.set(sameName(name),[...by.get(sameName(name))??[],id]);
 const shared=[...by.values()].flatMap(ids=>ids.length>1?ids:[]);
 if(!shared.length) return people;
 // A failed read leaves the names as they are.
 const {data}=await readByIds(shared,ids=>db.from('people').select('id,username').in('id',ids)).catch(()=>({data:null}));
 const usernames=new Map((data??[]).map((/** @type {{id:string,username:string|null}} */ row)=>[row.id,row.username]));
 const named=toldApart(people.map(({id,name})=>({name,username:usernames.get(id)})));
 return people.map((one,at)=>({...one,name:named[at].name}));
}

/** People to choose from, by name. @template {{name:string}} P @param {P[]} people @returns {P[]} */
export const byName=people=>[...people].sort((a,b)=>compareNames(a.name,b.name));
