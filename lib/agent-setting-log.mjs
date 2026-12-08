import { createHash } from 'node:crypto';

// One changed setting of an Agent is one row of the Company log, however often the save is tried (#1545). A save writes
// the Engine first and the row after, and the row can fail: the save then says it failed, and the same save again finds
// the Engine already holding the value. The newest row for the same setting is the mark of what was last logged. A save
// the Engine took always writes its row; a save the Engine already held (nothing changed) writes none when the mark is
// its value, and completes the row a failed write missed when the mark is no row or another value. About and Voice keep
// no text: their row holds a digest of the value the Engine keeps.
//
// `field` is a page field logged by log_agent_setting (about, voice, archive); `setting` is an Engine key logged by
// log_engine_setting with the value before and after. `new` is what the Engine holds after the save, in the form its row
// keeps; `old` is what it held before, and is used only when the save changed it. `changed` says whether the Engine took
// a change in this save, for a field whose row keeps no value before (About and Voice); where a value before is logged
// it is read from `old`. A row completed on a retry names the value last logged before it, never the value the Engine
// holds now.

// The digest a row keeps of a field whose text it never holds: the same value gives the same mark, and no text does.
/** @param {unknown} value */
export const settingMark=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Writes the row of one Agent setting's save, unless the Engine already held the value and the newest logged one is that
 * same value. Answers whether the row is in the log now: false when a write the database refused leaves it missing,
 * which the page shows as the save's failure (a retry then completes it).
 * @param {any} db the signed-in person's own session
 * @param {{company:string,agent:string,field?:string|null,setting?:string|null,old?:unknown,new:unknown,changed?:boolean}} change
 */
export async function logSettingChange(db,{company,agent,field=null,setting=null,old=null,new:value,changed}) {
 // Whether this save wrote the Engine: a value before and after that differ, or the caller's own answer for a field that
 // keeps no value before it. A save that changed nothing only completes a row the mark says is missing.
 const wrote=changed??(old!==null&&String(old)!==String(value));
 // What was last logged for this one setting; a read that failed says nothing, and the write below still tries the row.
 let last=null;
 try {
  const {data,error}=await db.rpc('agent_setting_logged',{c:company,agent,field,setting});
  if(!error) last=data??null;
 } catch { /* the write below decides */ }
 // The same value is already logged and this save changed nothing: a save that changed nothing, or one tried again after
 // its row was written.
 if(!wrote&&last!==null&&String(last)===String(value)) return true;
 // The row of a save that changed nothing completes one whose write failed, so the value before it is the one last
 // logged. About and Voice name none: their row keeps no value before it.
 const before=field==='about'||field==='voice'?null:wrote?old:last;
 try {
  const {error}=field
   ?await db.rpc('log_agent_setting',{c:company,agent,field,old_value:before,new_value:value})
   :await db.rpc('log_engine_setting',{c:company,agent,setting,old_value:before,new_value:value});
  if(!error) return true;
  console.error('Agent setting change not logged',field??setting,error.code||'');
 } catch { console.error('Agent setting change not logged',field??setting); }
 return false;
}
