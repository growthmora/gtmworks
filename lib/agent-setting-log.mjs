import { createHash } from 'node:crypto';

// One changed setting of an Agent is one row of the Company log, however often the save is tried (#1545). A save writes
// the Engine first and the row after, and the row can fail: the save then says it failed, and the same save again finds
// the Engine already holding the value. So a save that changes the Engine records the row it owes in the
// `agent_setting_owed` table just before it writes it, and the row clears the mark in the same call. A row the database
// refused leaves its mark, and the next save of that setting completes it. A save that changed nothing writes none: it
// only completes a row the mark says is owed, for exactly its value — which is how a retry and a save that simply found
// the value in place are told apart. About and Voice keep no text: their row holds a digest of the value the Engine keeps.
//
// `field` is a page field logged by log_agent_setting (about, voice, archive); `setting` is an Engine key logged by
// log_engine_setting with the value before and after. `new` is what the Engine holds after the save, in the form its row
// keeps; `old` is what it held before, and is used only when the save changed it. `changed` says whether the Engine took
// a change in this save, for a field whose row keeps no value before (About and Voice); where a value before is logged
// it is read from `old`. A row completed on a retry names the value last logged before it.

// The digest a row keeps of a field whose text it never holds: the same value gives the same mark, and no text does.
/** @param {unknown} value */
export const settingMark=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** @param {unknown} value */
const loggedValue=value=>Array.isArray(value)?value.join(', '):value;

// The row one save writes, with its value before and after; whether the database took it.
/** @param {any} db @param {{c:string,agent:string,field:string|null,setting:string|null,old:unknown,new:unknown}} row */
async function writeRow(db,{c,agent,field,setting,old,new:value}) {
 try {
  const {error}=field
   ?await db.rpc('log_agent_setting',{c,agent,field,old_value:old,new_value:value})
   :await db.rpc('log_engine_setting',{c,agent,setting,old_value:old,new_value:value});
  if(!error) return true;
  console.error('Agent setting change not logged',field??setting,error.code||'');
 } catch { console.error('Agent setting change not logged',field??setting); }
 return false;
}

/**
 * Writes the row of one Agent setting's save. A save the Engine took always writes one, and records it as owed first so
 * a refused row is completed by the next save. A save the Engine already held writes one only when the setting owes that
 * exact value (the mark a failed write left); otherwise it writes none. Answers whether the log holds the row now: false
 * when a write the database refused leaves it missing or owed, which the page shows as the save's failure.
 * @param {any} db the signed-in person's own session
 * @param {{company:string,agent:string,field?:string|null,setting?:string|null,old?:unknown,new:unknown,changed?:boolean}} change
 */
export async function logSettingChange(db,{company,agent,field=null,setting=null,old:before=null,new:after,changed}) {
 // A list (an Agent's commands it never runs, the sites it never opens, #3707) is logged as its items in one line: a row
 // holds one value before and after.
 const old=loggedValue(before), value=loggedValue(after);
 // Whether this save wrote the Engine: a value before and after that differ, or the caller's own answer for a field that
 // keeps no value before it.
 const wrote=changed??(old!==null&&String(old)!==String(value));
 const target={c:company,agent,field,setting};
 if(wrote) {
  // The row is owed before it is attempted: one the database refuses is completed by the next save of this setting.
  try { await db.rpc('mark_agent_setting_row',{...target,value:String(value)}); } catch { /* the row below still tries */ }
  return await writeRow(db,{...target,old:field==='about'||field==='voice'?null:old,new:value});
 }
 // A save that changed nothing: what is logged and what a failed write left owed for this setting.
 /** @type {{logged?:unknown,owed?:unknown}|null} */
 let mark=null;
 try {
  const {data,error}=await db.rpc('agent_setting_logged',target);
  if(!error) mark=data&&typeof data==='object'?data:null;
 } catch { /* a mark that cannot be read is no answer */ }
 if(mark===null) return false;
 // Nothing owed for this value: a save that found the value in place writes no row.
 if(mark.owed===null||mark.owed===undefined||String(mark.owed)!==String(value)) return true;
 // The row a failed write missed. The mark is only there because its row was never written (the row clears it), so it is
 // completed even when an older row happens to hold the same value: the change back to that value is unlogged. Its
 // "before" is the value last logged (none for About and Voice, which keep no value).
 return await writeRow(db,{...target,old:field==='about'||field==='voice'?null:mark.logged??null,new:value});
}
