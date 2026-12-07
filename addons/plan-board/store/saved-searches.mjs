import { visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { mostSavedSearches, savedSearchOf, searchFilters } from '../public/saved-search.mjs';
import { searchOf } from '../search-query.mjs';
import { idOf, notFound } from './access.mjs';
import { iso } from './rows.mjs';
import { pageFiltersOf } from './search.mjs';

// Saved searches (#1865, spec #1365): the search page's searches a person saved, their words and the page's filters
// (../public/saved-search.mjs), theirs alone (plan_board.saved_searches). Anyone who searches saves: a Member, a Company
// Viewer and a Guest; a visitor to a public board has no search and none. Another person's saved search is as if it
// were not there.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A saved search as the search page lists it. @typedef {{id:string,query:string,words:string,made:string}} SavedSearch */

/** The person asking: anyone with a standing in the Company, no visitor. @param {Asker} by */
const person=by=>{ if(!by.person||by.role===visitor) throw notFound(); return by.person; };
/** A row as the page reads it. @param {{id:string,query:string,words:string,made:Date|string}} row @returns {SavedSearch} */
const savedOf=row=>({id:row.id,query:row.query,words:row.words,made:/** @type {string} */(iso(row.made))});

/** @param {StoreFrame} frame */
export const savedSearchesStore=({inCompany})=>({
  /** The person's saved searches, in the order they saved them. @param {Asker} by @returns {Promise<SavedSearch[]>} */
  savedSearches:by=>inCompany(by,async db=>{
   const me=person(by);
   return (await db.query('select id,query,words,made_at as made from plan_board.saved_searches where company_id=$1 and person_id=$2 order by made_at,id',
    [by.company,me])).map(savedOf);
  },{snapshot:true}),
  /**
   * The search the person is on, saved: its query as the search page's address holds it (`?` and all, or without), its
   * filters checked as the search checks them and its words as a search reads them, kept as the form writes it. A search
   * already saved is kept once (`made` false); past the most a person saves, it is refused.
   * @param {Asker} by @param {{query?:unknown}} body @returns {Promise<{saved:SavedSearch,made:boolean}>}
   */
  saveSearch:(by,body)=>inCompany(by,async db=>{
   const me=person(by);
   if(typeof body.query!=='string'||body.query.length>4000) throw new Refused(400,'savedSearchInvalid');
   const asked=new URLSearchParams(body.query.replace(/^\?/,''));
   searchOf(asked.get('q'));
   pageFiltersOf(Object.fromEntries(searchFilters.map(name=>[name,name==='descriptions'?(asked.getAll(name).includes('0')?'0':''):asked.get(name)])));
   const {words,query}=savedSearchOf(asked);
   if(!words) throw new Refused(400,'savedSearchInvalid');
   // One save of a person's at a time, so two at once never pass the most between them.
   await db.query("select pg_advisory_xact_lock(hashtextextended('plan_board saved searches '||$1::text||' '||$2::text,0))",[by.company,me]);
   const [kept]=await db.query('select id,query,words,made_at as made from plan_board.saved_searches where company_id=$1 and person_id=$2 and query=$3',[by.company,me,query]);
   if(kept) return {saved:savedOf(kept),made:false};
   const [{count}]=await db.query('select count(*)::int as count from plan_board.saved_searches where company_id=$1 and person_id=$2',[by.company,me]);
   if(count>=mostSavedSearches) throw new Refused(409,'tooManySavedSearches');
   const [made]=await db.query(`insert into plan_board.saved_searches(company_id,person_id,query,words) values ($1,$2,$3,$4)
    returning id,query,words,made_at as made`,[by.company,me,query,words]);
   return {saved:savedOf(made),made:true};
  }),
  /** One of the person's saved searches deleted; another's, or one gone, is not found. @param {Asker} by @param {string} id */
  deleteSavedSearch:(by,id)=>inCompany(by,async db=>{
   const me=person(by);
   const gone=await db.query('delete from plan_board.saved_searches where id=$1 and company_id=$2 and person_id=$3 returning id',[idOf(id),by.company,me]);
   if(!gone.length) throw notFound();
   return {deleted:gone[0].id};
  }),
});
