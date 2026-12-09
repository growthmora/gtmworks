// The Company log and the rows it owes, as a settings test answers them (#1545): the row each log write takes, the
// newest value one Agent setting logged and the value a failed write left owed (agent_setting_logged), a mark a save
// records before its row, and a write or read the test makes fail. Every row a test writes is written; a row the test
// fails leaves its mark, as the database does, so the next save completes it.
export function settingLog() {
 /** @type {{name:string,args:Record<string,any>}[]} */
 const rows=[];
 /** @type {Map<string,string>} */
 const owed=new Map();
 const failures={write:0,read:0};
 /** The field or setting one call names. @param {Record<string,any>} args */
 const key=args=>args.field?`field:${args.field}`:`setting:${args.setting}`;
 /** The newest value logged for one field or setting, as agent_setting_logged answers it. @param {Record<string,any>} args */
 const newest=args=>{
  const found=rows.filter(row=>row.args.c===args.c&&row.args.agent===args.agent
   &&(args.field?row.name==='log_agent_setting'&&row.args.field===args.field:row.name==='log_engine_setting'&&row.args.setting===args.setting));
  return found.length?found.at(-1).args.new_value:null;
 };
 return {
  /** Every row the log took, oldest first, with the RPC that took it and its arguments. */
  rows,
  newest,
  /** Makes the next `times` log writes fail, as a database that could not take the row answers. */
  failWrite(times=1) { failures.write=times; },
  /** Makes the next `times` reads of the log fail. */
  failRead(times=1) { failures.read=times; },
  /** The value one field or setting still owes a row for, or null. @param {Record<string,any>} args */
  owed:args=>owed.get(key(args))??null,
  /** The arguments of every call one RPC took, oldest first, as the older tests keep them. @param {string} name */
  args(name) { return rows.filter(row=>row.name===name).map(row=>row.args); },
  /**
   * One RPC of the log as the database answers it, or null for a name that is not the log's.
   * @param {string} name @param {Record<string,any>} args
   */
  answer(name,args) {
   if(name==='agent_setting_logged') {
    if(failures.read>0) { failures.read--; return {data:null,error:{code:'42501',message:'log read failed'}}; }
    return {data:{logged:newest(args),owed:owed.get(key(args))??null},error:null};
   }
   if(name==='mark_agent_setting_row') { owed.set(key(args),args.value); return {data:null,error:null}; }
   if(name!=='log_agent_setting'&&name!=='log_engine_setting') return null;
   if(failures.write>0) { failures.write--; return {data:null,error:{code:'42501',message:'log write failed'}}; }
   rows.push({name,args});
   owed.delete(key(args));
   return {data:null,error:null};
  },
 };
}
