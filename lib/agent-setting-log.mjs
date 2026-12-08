import { createHash } from 'node:crypto';

// One changed setting of an Agent is one row of the Company log, however often the save is tried (#1545). A save writes
// the Engine first and the row after, and the row can fail: the save then says it failed, and the same save again finds
// the Engine already holding the value. The newest row for the same setting is the mark of what was last logged, and a
// save whose value matches it writes none — so a retry completes the row the failed write missed (no row, or another
// value, reads as not logged), a save that changed nothing writes none, and a change never gets two rows. About and Voice
// keep no text: their row holds a digest of the value the Engine keeps.
//
// `field` is a page field logged by log_agent_setting (about, voice, archive); `setting` is an Engine key logged by
// log_engine_setting with the value before and after. `new` is what the Engine holds after the save, in the form its row
// keeps; `old` is what it held before, and is used only when the save changed it. A row completed on a retry names the
// value last logged before it, never the value the Engine holds now.

// The digest a row keeps of a field whose text it never holds: the same value gives the same mark, and no text does.
/** @param {unknown} value */
export const settingMark=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Writes the row of one Agent setting's save, unless the value it holds is already the newest logged one. Answers whether
 * the row is in the log now: false when a write the database refused leaves it missing, which the page shows as the
 * save's failure (a retry then completes it).
 * @param {any} db the signed-in person's own session
 * @param {{company:string,agent:string,field?:string|null,setting?:string|null,old?:unknown,new:unknown}} change
 */
export async function logSettingChange(db,{company,agent,field=null,setting=null,old=null,new:value}) {
 // What was last logged for this one setting; a read that failed says nothing, and the write's own check still keeps one
 // row per change.
 let last=null;
 try {
  const {data,error}=await db.rpc('agent_setting_logged',{c:company,agent,field,setting});
  if(!error) last=data??null;
 } catch { /* the write below decides, and the database keeps a change one row */ }
 // The same value is already logged: a save that changed nothing, or one tried again after its row was written.
 if(last!==null&&String(last)===String(value)) return true;
 // The Engine held this value before the save too (an unchanged write): the row completes one whose write failed, so the
 // value before it is the one last logged. About and Voice name none: their row keeps no value before it.
 const before=field==='about'||field==='voice'?null:old!==null&&String(old)!==String(value)?old:last;
 try {
  const {error}=field
   ?await db.rpc('log_agent_setting',{c:company,agent,field,old_value:before,new_value:value})
   :await db.rpc('log_engine_setting',{c:company,agent,setting,old_value:before,new_value:value});
  if(!error) return true;
  console.error('Agent setting change not logged',field??setting,error.code||'');
 } catch { console.error('Agent setting change not logged',field??setting); }
 return false;
}
