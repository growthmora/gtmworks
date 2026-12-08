// The Company log as a settings test answers it (#1545): the row each log write takes, the newest value one Agent
// setting logged (agent_setting_logged), and a write or read the test makes fail. The database's own rule — a value the
// newest row already holds is not written again — lives in supabase/; this answers the two the same way, so a save tried
// again leaves one row.
export function settingLog() {
 /** @type {{name:string,args:Record<string,any>}[]} */
 const rows=[];
 const failures={write:0,read:0};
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
  /** Makes the next `times` log reads fail. */
  failRead(times=1) { failures.read=times; },
  /** The arguments of every call one log RPC took, oldest first, as the older tests keep them. @param {string} name */
  args(name) { return rows.filter(row=>row.name===name).map(row=>row.args); },
  /**
   * One RPC of the log as the database answers it, or null for a name that is not the log's.
   * @param {string} name @param {Record<string,any>} args
   */
  answer(name,args) {
   if(name==='agent_setting_logged') {
    if(failures.read>0) { failures.read--; return {data:null,error:{code:'42501',message:'log read failed'}}; }
    return {data:newest(args),error:null};
   }
   if(name!=='log_agent_setting'&&name!=='log_engine_setting') return null;
   if(failures.write>0) { failures.write--; return {data:null,error:{code:'42501',message:'log write failed'}}; }
   if(args.new_value!==null&&String(newest(args))===String(args.new_value)) return {data:null,error:null};
   rows.push({name,args});
   return {data:null,error:null};
  },
 };
}
