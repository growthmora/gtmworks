import { companyEngine } from './engine/handle.mjs';
import { signInSite } from './sign-in-site.mjs';
import { logSignInChange } from './sign-in-log.mjs';

// Settings › Saved sign-ins (#5403, ADR 0098): the sign-ins every Agent of the Company can use, read from the Engine's own vault,
// and an Administrator's to add, change and remove. gtmworks keeps none of them: the list is read each time it is shown, a password
// goes from the request to the Engine's socket and nowhere else, and the Activity log is told who did what for which site.

/** @param {any} db @param {string} company */
const isOwner=async(db,company)=>{ const {data,error}=await db.rpc('is_company_owner',{c:company}); return !error&&data===true; };

/** The list, for an Administrator alone. @param {any} db @param {{company:string}} asked
 * @returns {Promise<{state:'found',signIns:import('./engine/saved-sign-ins.mjs').SavedSignIn[]}|{state:'unopened'|'unreachable'}>} */
export async function readSavedSignIns(db,{company}) {
 if(!await isOwner(db,company)) return {state:'unreachable'};
 const engine=await companyEngine(company);
 return engine?await engine.signIns.read():{state:'unreachable'};
}

// Why nothing was done, in the words the page has for each (`signInsError.<code>`), with the answer's status.
/** @type {Record<string,number>} */
const refusals={invalid:400,noSite:400,notAllowed:403,gone:409,same:409,changedSince:409,unopened:409,refused:502,unsure:502,unreachable:503};
/** @param {string} error */
const refused=error=>({status:refusals[error]??502,body:{error}});

// The fields as they may be given: a name and a label are one line, trimmed; a password is what was typed, as it was typed. An
// empty one was not given. Null for one that cannot be used.
const longest={name:1000,label:100,password:4000};
/** @param {Record<string,unknown>} given @returns {{name?:string,label?:string,password?:string}|null} */
function fieldsOf(given) {
 /** @type {{name?:string,label?:string,password?:string}} */
 const fields={};
 for(const key of /** @type {const} */(['name','label','password'])) {
  const value=given[key]; if(value===undefined) continue;
  if(typeof value!=='string') return null;
  const text=key==='password'?value:value.trim();
  if(text.length>longest[key]||/[\r\n\0]/.test(text)) return null;
  if(text) fields[key]=text;
 }
 return fields;
}

/** One act of an Administrator's. The answer holds nothing of what was sent.
 * @param {any} db @param {{company:string,person:string,intent?:unknown,id?:unknown,revision?:unknown,site?:unknown,name?:unknown,label?:unknown,password?:unknown}} asked */
export async function changeSavedSignIn(db,{company,person,intent,id,revision,site:address,...given}) {
 if(!await isOwner(db,company)) return refused('notAllowed');
 const fields=fieldsOf(given);
 if(!fields) return refused('invalid');
 const known=typeof id==='string'&&/^[\w-]{1,120}$/.test(id)?id:null;
 const site=signInSite(address);
 if(intent==='add') { if(!site) return refused('noSite'); if(!fields.name||!fields.password) return refused('invalid'); }
 else if(intent==='change') { if(!known||typeof revision!=='number'||!Number.isInteger(revision)||!Object.keys(fields).length) return refused('invalid'); }
 else if(intent!=='remove'||!known) return refused('invalid');
 const engine=await companyEngine(company);
 if(!engine) return refused('unreachable');
 const {signIns}=engine;
 const done=intent==='add'?await signIns.add({site:/** @type {string} */(site),name:/** @type {string} */(fields.name),password:/** @type {string} */(fields.password),label:fields.label})
  :intent==='change'?await signIns.change({id:/** @type {string} */(known),revision:/** @type {number} */(revision),...fields})
  :await signIns.remove({id:/** @type {string} */(known)});
 if(!('site' in done)) return refused(done.state);
 await logSignInChange({company,person,act:done.state,site:done.site});
 return {status:200,body:{done:done.state,site:done.site}};
}
