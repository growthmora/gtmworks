import { aiAccountFaults } from './company-account-faults.mjs';
import { companyWorkFaults } from './company-work-faults.mjs';

// The alerts a Company's Administrators find in the bell (#4438): something stopped its Agents and needs a person. Once a
// minute the worker asks each kind of fault what is wrong now and gives the answer to the database, which keeps one open
// alert per fault (supabase/migrations/20270813044380_company_alerts.sql). An alert ends when its fault does and never
// because someone read it; the same fault later is a new alert.
//
// Nothing here remembers a fault: the source says what is wrong each time. The one thing kept between passes, in the
// worker's memory, is what the last pass answered, because Hermes clears an account's mark for the moment it tries the
// account again: a fault is raised, and an alert ended, only when two passes in a row say so. With the pass before a
// failure a minute old at most and the bell's own read each minute, an alert is seen well within five minutes.
//
// An AI account that stops breaks Routines and requests too, so the accounts are read first and what failed because of one
// raises nothing beside its alert (#4440, lib/company-work-faults.mjs).
//
// A new kind is a reader here, its value in the table's check, and its words in app/shell-alerts.tsx.
// keep_company_alerts answers the alerts it raised, once each: what is sent when a fault starts hangs on that (#4439).

/** Every kind of fault of one Company, each as its source says now, null for one that did not answer.
 * @param {any} work @returns {Promise<Record<string,import('./company-account-faults.mjs').Faults|null>>} */
async function companyFaults(work) {
 const failed=(/** @type {string} */ kind)=>(/** @type {any} */ failure)=>{ console.error('Alerts not read:',work.company_id,kind,failure?.message||'unknown error'); return null; };
 const accounts=await aiAccountFaults({...work,alerts:work.alerts.filter((/** @type {any} */ row)=>row.kind==='ai_account')}).catch(failed('ai_account'));
 return {ai_account:accounts,...await companyWorkFaults(work,accounts).catch(failed('work'))??{app:null,routine:null,request:null}};
}

/** @typedef {{found:Set<string>,over:Set<string>}} Last what the last pass found, and which open alerts it found over */

const same=(/** @type {any} */ one,/** @type {any} */ other)=>one.reason===other.reason&&JSON.stringify(one.names)===JSON.stringify(other.names);

/** One kind of a Company's faults given to the database; answers how many alerts were raised.
 * @param {any} db @param {Map<string,Last>} memory @param {any} work @param {string} kind @param {import('./company-account-faults.mjs').Faults|null} answer */
async function keepKind(db,memory,work,kind,answer) {
 try {
  const alerts=work.alerts.filter((/** @type {any} */ row)=>row.kind===kind);
  // A source that did not answer says nothing, neither that a fault began nor that one ended, and what it said before is
  // no longer the pass before.
  const at=`${work.company_id}:${kind}`; const last=memory.get(at);
  if(!answer) { memory.delete(at); return 0; }
  const found=new Set(answer.faults.map(fault=>fault.subject));
  const over=new Set(alerts.map((/** @type {any} */ row)=>row.subject).filter((/** @type {string} */ subject)=>!found.has(subject)&&!answer.held.includes(subject)));
  memory.set(at,{found,over});
  const faults=answer.faults.filter(fault=>{ const open=alerts.find((/** @type {any} */ row)=>row.subject===fault.subject); return open?!same(open,fault):last?.found.has(fault.subject); });
  const ended=[...over].filter(subject=>last?.over.has(subject));
  if(!faults.length&&!ended.length) return 0;
  const kept=await db.rpc('keep_company_alerts',{c:work.company_id,k:kind,faults,over:ended});
  if(kept.error) throw kept.error;
  return kept.data?.length??0;
 } catch(failure) { console.error('Alerts not kept:',work.company_id,kind,/** @type {any} */(failure)?.message||'unknown error'); return 0; }
}

/** One pass over every Company with an Engine. `db` is the worker's service-role client; `memory` lives as long as the
 * worker. Answers how many alerts were raised. @param {any} db @param {{memory?:Map<string,Last>}} [options] */
export async function keepCompanyAlerts(db,{memory=new Map()}={}) {
 const {data,error}=await db.rpc('company_alerts_work');
 if(error) throw error;
 const raised=await Promise.all((data||[]).map(async(/** @type {any} */ work)=>
  Promise.all(Object.entries(await companyFaults(work)).map(([kind,answer])=>keepKind(db,memory,work,kind,answer)))));
 return raised.flat().reduce((sum,one)=>sum+one,0);
}
