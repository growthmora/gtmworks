// a Routine of my own on Web Editor, put back to 9:00 on Mondays on every call
import { door } from '../walk.mjs';
import { agent } from './setup.mjs';
export async function routine() { const a=agent('Web Editor');
 await door(`const list=(fake.settings.cron.get(${JSON.stringify(a.profile)})??[]).filter(one=>!one.name.startsWith('Hw')); list.push({id:'4877abcdef01',name:'Hw shop price check',prompt:'Hw: check the shop prices against the menu card and say what differs.',skills:[],skill:null,model:null,provider:null,schedule:{kind:'cron',expr:'0 9 * * 1',display:'0 9 * * 1'},schedule_display:'0 9 * * 1',repeat:{times:null,completed:0},enabled:true,state:'scheduled',paused_at:null,paused_reason:null,created_at:new Date().toISOString(),next_run_at:new Date(Date.now()+864e5).toISOString(),last_run_at:null,last_status:null,last_error:null,deliver:'local',origin:null}); fake.settings.cron.set(${JSON.stringify(a.profile)},list); return 1;`);
 return a; }
