// The count behind spec #1050's measure (decision 0092, question 8): two weeks after Business lines reach an install, at least 90%
// of the Cards any Agent made sit under their right line. "Right" means no line-change comment, and not left under Whole
// Company while the work belongs to a line. It reads one Company's Engine board over the management listener, as
// gtmworks reads it (the Kanban plugin's own routes, the Engine's key), and opens no Hermes file. It changes nothing.
//
//   ENGINE_MANAGE=http://<engine>:9119 ENGINE_KEY=<the Engine's key> node docs/engine-probes/card-lines/count.mjs \
//     --from 2026-12-15 --to 2026-12-29 [--sample 20] [--seed <any text>]
// or, from where the Engine's management listener is reachable but the repository is not, piped on stdin:
//   … node --input-type=module - --from 2026-12-15 --to 2026-12-29 < docs/engine-probes/card-lines/count.mjs
//
// It prints, for the Cards an Agent made in [from, to) (UTC days; archived Cards included):
//   - made: every Card whose maker (`created_by`) is an Agent's profile, `co-<company id>` (Lead) or `ag-<agent id>`;
//   - corrected: those with at least one comment in the fixed form of the line route (lib/engine/gtmworks-plugin/lines.py,
//     #1156), author `gtmworks`, body `Line changed: <old> -> <new>, by <person>`; a Card corrected twice counts once;
//   - whole company: those not corrected that still carry no tenant, and a sample of them (20 by default, all of them when
//     there are fewer) for a person to read. Each one the person finds belongs to a line is wrong;
//   - the share right, as (made - corrected - wrong whole company) / made, where wrong whole company is the sample's share
//     found wrong times the whole-company count (exact when every one was read).
// The sample is drawn by a seeded shuffle, so the same seed draws the same Cards again.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const agentMaker=/^(co|ag)-[0-9a-f]{32}$/;
export const correction=/^Line changed: .+ -> .+, by .+$/;
export const correctionAuthor='gtmworks';

// A Card's line: its tenant, or null for Whole Company (none, or an empty one, which the Engine treats as none).
/** @param {unknown} tenant */
export const lineOf=tenant=>typeof tenant==='string'&&tenant.trim()?tenant:null;

const day=text=>{ if(!/^\d{4}-\d{2}-\d{2}$/.test(String(text))) throw new Error(`a day is YYYY-MM-DD: ${text}`); return Date.parse(`${text}T00:00:00Z`)/1000; };

/** @param {{manage:string,key:string,from:string,to:string,sample?:number,seed?:string,fetch?:typeof fetch}} options */
export async function countCardLines({manage,key,from,to,sample=20,seed='gtmworks',fetch:fetchWith=fetch}) {
 const route=async path=>{
  const response=await fetchWith(`${manage}/api/plugins/kanban${path}`,{headers:{Authorization:`Bearer ${key}`}});
  if(!response.ok) throw new Error(`${path}: the Engine answered ${response.status}`);
  return response.json();
 };
 const start=day(from), end=day(to);
 const board=await route('/board?include_archived=true');
 const tasks=board.columns.flatMap(column=>column.tasks);
 const made=tasks.filter(task=>agentMaker.test(String(task.created_by??''))&&task.created_at>=start&&task.created_at<end);
 const corrected=[];
 for(const task of made) {
  if(!task.comment_count) continue;
  const {comments}=await route(`/tasks/${encodeURIComponent(task.id)}`);
  if(comments.some(one=>one.author===correctionAuthor&&correction.test(String(one.body)))) corrected.push(task.id);
 }
 const whole=made.filter(task=>!corrected.includes(task.id)&&lineOf(task.tenant)===null);
 // A seeded order: each Card's place is the hash of the seed and its id.
 const order=id=>createHash('sha256').update(`${seed}:${id}`).digest('hex');
 const drawn=[...whole].sort((a,b)=>order(a.id).localeCompare(order(b.id))).slice(0,sample)
  .map(task=>({id:task.id,title:task.title,maker:task.created_by,status:task.status}));
 return {from,to,made:made.length,corrected:corrected.length,correctedCards:corrected,wholeCompany:whole.length,sample:drawn};
}

// The share right once a person has read the sample and found `wrong` of them belong to a line.
/** @param {{made:number,corrected:number,wholeCompany:number,sample:unknown[]}} count @param {number} wrong */
export function shareRight(count,wrong) {
 if(!count.made) return null;
 const sampled=count.sample.length;
 const wrongWhole=sampled?wrong/sampled*count.wholeCompany:0;
 return (count.made-count.corrected-wrongWhole)/count.made;
}

// Run as a file (`node count.mjs …`) or piped on stdin (`node --input-type=module - …`), never when imported.
if(process.argv[1]==='-'||import.meta.url===pathToFileURL(process.argv[1]??'').href) {
 const arg=name=>{ const at=process.argv.indexOf(`--${name}`); return at>0?process.argv[at+1]:undefined; };
 const manage=process.env.ENGINE_MANAGE, key=process.env.ENGINE_KEY;
 if(!manage||!key||!arg('from')||!arg('to')) { console.error('ENGINE_MANAGE=… ENGINE_KEY=… node count.mjs --from YYYY-MM-DD --to YYYY-MM-DD [--sample 20] [--seed text]'); process.exit(2); }
 const count=await countCardLines({manage,key,from:arg('from'),to:arg('to'),...(arg('sample')?{sample:Number(arg('sample'))}:{}),...(arg('seed')?{seed:arg('seed')}:{})});
 console.log(`Cards an Agent made from ${count.from} to ${count.to}: ${count.made}`);
 console.log(`corrected (a line-change comment): ${count.corrected}`);
 console.log(`left under Whole Company, not corrected: ${count.wholeCompany}; read these ${count.sample.length} and count the ones that belong to a line:`);
 for(const one of count.sample) console.log(`  ${one.id}  ${one.title}  (by ${one.maker}, ${one.status})`);
 console.log(`share right = (${count.made} - ${count.corrected} - wrong/${count.sample.length || 1} x ${count.wholeCompany}) / ${count.made}; at least 0.90 passes`);
}
