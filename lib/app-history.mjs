// Who added an App to the Company, when, and who last signed it in (#2519), read from gtmworks's own Activity log rows
// (company_log), never from the Engine: Hermes keeps each profile's server and its token, and no person. Nothing is stored
// for it: the rows are the ones the Activity log shows, read with the reader's own session, so its read policy decides
// what a reader is told, and a row the reader may not see is never named.
// - Added: the App's first app_connected row in the Company. A row the main Agent wrote as it gave the App to an Agent
//   (#1135, record_main_agent_app: details.given) says so, with the Agent it was given to.
// - Connected: the App's latest app_connected row the Apps screen wrote (source company_audit), named for what it is: the
//   last time a person connected the App by hand. For an App that connects by a sign-in that row is only ever written as
//   a sign-in finishes (finish_app_sign_in), so the page reads it as "Signed in by" for those Apps alone; for the others it
//   is the screen's direct connect (record_app_connected), and the page does not call it a sign-in.
// An App added before the Company's log began has no row, and reads as unknown; nothing is back-filled. Nor is one whose
// first row was written later for an Add whose own line was lost (#3111, record_app_connected_missing: details.recorded_later):
// that row names whoever finished the Add and when, and the Add's own actor and time are gone; nor is it ever the latest
// connect.

const appKey=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const columns='actor_name,created_at,source,details';
/** @typedef {{by:string|null,at:string,given?:{agent:string|null}}} AppEvent */
/** @param {any} row @returns {AppEvent|null} */
const eventOf=row=>{
 if(!row||typeof row.created_at!=='string') return null;
 const by=typeof row.actor_name==='string'&&row.actor_name.trim()?row.actor_name:null;
 const details=row.details&&typeof row.details==='object'?row.details:{};
 return {by,at:row.created_at,...(details.given===true?{given:{agent:typeof details.agent_name==='string'&&details.agent_name?details.agent_name:null}}:{})};
};

// null when the log cannot be read now (the page then says nothing of it rather than "unknown").
/** @param {any} db @param {{company:string,app:string}} request @returns {Promise<{added:AppEvent|null,connected:AppEvent|null}|null>} */
export async function readAppHistory(db,{company,app}) {
 if(typeof app!=='string'||!appKey.test(app)) return null;
 const rows=()=>db.from('company_log').select(columns).eq('company_id',company).eq('action','app_connected').eq('details->>app',app);
 const [first,latest]=await Promise.all([
  rows().order('created_at',{ascending:true}).order('id',{ascending:true}).limit(1).maybeSingle(),
  // A line written later (#3111) names whoever finished an Add and when, never a connect by hand: it is stepped past.
  rows().eq('source','company_audit').is('details->>recorded_later',null).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1).maybeSingle(),
 ]);
 if(first.error||latest.error) return null;
 return {added:first.data?.details?.recorded_later===true?null:eventOf(first.data),connected:eventOf(latest.data)};
}
