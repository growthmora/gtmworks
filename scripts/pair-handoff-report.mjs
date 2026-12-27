// The tables of the pair handoff proof's report (docs/measurements/pair-handoff-replay*.md, #3527, #3652), made from a
// run's evidence file alone and judged again by the grader (scripts/pair-handoff-verdict.mjs), so the report says what
// the evidence holds and nothing typed by hand: the matrix by invariant, each journey's continuity and cadence by window,
// the failure matrix's windows with its failover witnesses and longest member-page wait, the usable-content timings per
// journey, trigger to save per journey and per write, the writes across a failure, and where the time went in every
// window whose continuity failed, beside the baseline and its gate (#3755, scripts/pair-load.mjs), with the gateway's own
// account of each slow request in it (#5355).
//   node scripts/pair-handoff-report.mjs <evidence.json>   prints the tables as Markdown
import { blindness, judgeAgain, overall, overlapIn } from './pair-handoff-verdict.mjs';
import { databaseBetween, loadIn } from './pair-load.mjs';

/** The value at a share of some numbers (0.5 the middle), or null with none. @param {number[]} values @param {number} share */
export const percentile=(values,share)=>{ const sorted=[...values].sort((a,b)=>a-b); return sorted.length?sorted[Math.min(sorted.length-1,Math.floor(sorted.length*share))]:null; };
const ms=(/** @type {number|null|undefined} */ value)=>typeof value==='number'?String(Math.round(value)):'';
const cell=(/** @type {unknown} */ value)=>String(value??'').replace(/\|/g,'\\|').replace(/\n/g,' ');
const row=(/** @type {unknown[]} */ cells)=>`| ${cells.map(cell).join(' | ')} |`;
const table=(/** @type {string[]} */ head,/** @type {unknown[][]} */ rows)=>[row(head),`|${head.map(()=>'---').join('|')}|`,...rows.map(row)].join('\n');
const details=(/** @type {string} */ summary,/** @type {string} */ body)=>`<details><summary>${summary}</summary>\n\n${body}\n\n</details>`;

/** The run's spans for its usable-content timings, from its own phases: the baseline, its gate when the run has one
 * (A alone under the probes, nothing else asked, #3652's follow-up), the switch's span, the adverse cases and the
 * failure matrix. @param {any} evidence */
export function spansOf(evidence) {
 const at=(/** @type {string} */ prefix)=>evidence.phases?.find((/** @type {any} */ found)=>found.name.startsWith(prefix))?.at??null;
 const gate=evidence.baselineGate??null;
 return [{name:'baseline (A alone, no update)',from:at('baseline: '),to:at('baseline gate')??at('warm-up')},
  ...(gate?[{name:'baseline gate (A alone under the probes, nothing else asked)',from:gate.from,to:gate.to}]:[]),{name:'warm-up, switch, owners and rollback',from:at('warm-up'),to:at('adverse')},
  {name:'unready candidate and broken pin',from:at('adverse'),to:evidence.failures?.from??at('failures')},{name:'failure matrix (20 cases)',from:evidence.failures?.from??null,to:evidence.failures?.to??null}]
  .filter(span=>typeof span.from==='number'&&typeof span.to==='number');
}

/** Each journey's answers in each span: samples, errors, closed, the answer's time at p50, p95 and most, the median gap
 * between sends and the most requests in flight at once. @param {any} evidence */
export function usableContent(evidence) {
 return Object.entries(evidence.journeys??{}).flatMap(([journey,samples])=>spansOf(evidence).map(span=>{
  const inside=/** @type {any[]} */ (samples).filter(sample=>sample.at>=span.from&&sample.at<span.to);
  const waits=inside.filter(sample=>typeof sample.end==='number').map(sample=>sample.end-sample.at);
  const seen=blindness(inside,span);
  return {journey,span:span.name,samples:inside.length,errors:inside.filter(sample=>!sample.ok).length,closed:inside.filter(sample=>sample.closed).length,p50:percentile(waits,0.5),p95:percentile(waits,0.95),max:waits.length?Math.max(...waits):null,cadence:seen.cadence,overlap:overlapIn(inside,span)};
 }));
}

/** Trigger to save per journey (#3652): the writes of each journey timed to their saved row, the ones refused and not
 * saved, and the trigger-to-answer and trigger-to-save times at p50, p95 and most. @param {any[]} writes */
export function savedByJourney(writes) {
 return [...new Set(writes.map(write=>write.journey))].map(journey=>{
  const all=writes.filter(write=>write.journey===journey), saved=all.filter(write=>write.rows===1&&typeof write.saved==='number').map(write=>write.saved);
  const answered=all.filter(write=>typeof write.answered==='number').map(write=>write.answered);
  return {journey,writes:all.length,saved:saved.length,notSaved:all.filter(write=>write.rows===0).length,answerP50:percentile(answered,0.5),answerMax:answered.length?Math.max(...answered):null,savedP50:percentile(saved,0.5),savedP95:percentile(saved,0.95),savedMax:saved.length?Math.max(...saved):null};
 });
}

/** Every window whose continuity failed, the broken fixtures left out: its journey, its name, its span and the longest
 * wait in it. @param {any} evidence @param {Record<string,any>} verdicts */
const failedWindows=(evidence,verdicts)=>Object.entries(evidence.observations??{}).filter(([name,found])=>/** @type {any} */ (found).check==='continuity'&&!name.startsWith('broken fixture')&&verdicts[name]?.verdict==='fail').map(([name,found])=>{
 const [journey,...rest]=name.replace(/^continuity: /,'').split(', ');
 return {journey,window:rest.join(', '),span:/** @type {{from:number,to:number}} */ (/** @type {any} */ (found).args[1]),longestWait:verdicts[name].longestWait};
});

/** Where the time went (#3755): for the baseline, its gate and every window whose continuity failed, the busiest CPUs
 * (a container's, or the runner's Chromium or Node, each as a share of one CPU: mean over the window and its most in any
 * second), A's event loop (the most it held a request up, its p99 and how busy it was), and the probe
 * thread's own loop. Empty when the run sampled nothing (before #3755). @param {any} evidence @param {Record<string,any>} verdicts */
export function loadByWindow(evidence,verdicts) {
 if(!evidence.load) return [];
 const windows=new Map(spansOf(evidence).filter(span=>span.name.startsWith('baseline')).map(span=>[span.name,{from:span.from,to:span.to,failed:[]}]));
 for(const {journey,window,span,longestWait} of failedWindows(evidence,verdicts)) {
  const entry=windows.get(window)??{from:span.from,to:span.to,failed:[]};
  entry.failed.push(`${journey} ${Math.round(longestWait)}`); windows.set(window,entry);
 }
 return [...windows].map(([window,{from,to,failed}])=>({window,from,to,failed,...loadIn(evidence.load,{from,to})}));
}

/** The slow requests of every window whose continuity failed (#5355): each failed observation's own journey, the requests
 * that overlapped its window, as blindness counts them. @param {any} evidence @param {Record<string,any>} verdicts */
const slowInFailedWindows=(evidence,verdicts)=>failedWindows(evidence,verdicts).flatMap(({journey,window,span})=>
 (evidence.slowRequests??[]).filter((/** @type {any} */ found)=>found.journey===journey&&found.at<=span.to&&found.at+found.waited>=span.from).map((/** @type {any} */ found)=>({window,...found})));

/** The report's tables, as Markdown. @param {any} evidence */
export function reportTables(evidence) {
 const verdicts=judgeAgain(evidence);
 const by=(/** @type {string} */ verdict)=>Object.entries(verdicts).filter(([,judged])=>judged.verdict===verdict);
 const out=[`**Judged again: ${overall(verdicts).toUpperCase()}**, ${by('pass').length} pass, ${by('fail').length} fail, ${by('inconclusive').length} inconclusive.`,''];
 if(evidence.placement) out.push('## Where the browser and probes ran (#3755)','',`- **Placement:** ${cell(evidence.placement.where??evidence.placement.mode??'not recorded')}`,'');
 out.push('## Matrix by invariant','');
 for(const verdict of ['fail','inconclusive','pass']) { const found=by(verdict); out.push(details(verdict==='pass'?`pass (${found.length})`:`<b>${verdict} (${found.length})</b>`,found.map(([name,judged])=>`- ${name}: ${judged.reason}`).join('\n')||'- none'),''); }
 // Continuity and cadence, each window of each journey, as the grader judged them.
 const windows=Object.entries(evidence.observations??{}).filter(([name,found])=>/** @type {any} */ (found).check==='continuity'&&!name.startsWith('broken fixture'));
 out.push(details('Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)',table(['observation','verdict','samples','errors','closed','median gap ms','longest blind ms','longest wait ms'],
  windows.map(([name])=>{ const judged=/** @type {any} */ (verdicts[name]); return [name.replace(/^continuity: /,''),judged.verdict,judged.samples,judged.errors,judged.closed,ms(judged.cadence),ms(judged.longestBlind),ms(judged.longestWait)]; }))),'');
 const cadences=Object.entries(evidence.observations??{}).filter(([,found])=>/** @type {any} */ (found).check==='probedAtCadence').map(([name])=>name);
 const gates=Object.entries(evidence.observations??{}).filter(([,found])=>/** @type {any} */ (found).check==='cleanBaseline').map(([name])=>name);
 if(gates.length) out.push('## The baseline gate: A alone under the probes (#3652\'s follow-up)','',table(['observation','verdict','samples','longest wait ms','reason'],gates.map(name=>{ const judged=/** @type {any} */ (verdicts[name]); return [name,judged.verdict,judged.samples,ms(judged.longestWait),judged.reason]; })),'');
 if(cadences.length) out.push('## The probes\' cadence (#3652)','',table(['observation','verdict','reason'],cadences.map(name=>[name,verdicts[name].verdict,verdicts[name].reason])),'');
 // The failure matrix's windows, with the failover's marked reads and the member page's longest wait.
 const cases=evidence.failures?.cases??[];
 if(cases.length) out.push(details('Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page\'s longest wait (ms from the case\'s start; witness reads by outcome)',
  table(['case','fault','landed','commit','detected','routed back','confirmed','gate','denied','witness','witness reads','member page waited'],cases.map((/** @type {any} */ found)=>{
   const witness=evidence.observations?.[`failure: ${found.label}: routing`]?.args?.[0]?.witness??null;
   return [found.label,ms(found.faultAt),found.landed,found.commit?found.commit.join('–'):'',found.detected?`${found.detected.why} +${found.detected.afterFault}`:'',found.routedBack?found.routedBack.join('–'):'',found.confirmed??'',found.gate?`${found.gate.status} ${found.gate.role??''}`:'',found.denied??'',
    witness?.outcome??'',witness?.reads?Object.entries(witness.reads).map(([outcome,count])=>`${outcome} ${count}`).join(', '):'',found.member?`${found.member.waited} (${found.member.status}${found.member.identity?` ${found.member.identity}`:''})`:''];
  }))),'');
 out.push('## Usable-content timings per journey (probe answers, ms)','',table(['journey','span','samples','errors','closed','answer p50','p95','max','median gap','most in flight'],
  usableContent(evidence).map(found=>[found.journey,found.span,found.samples,found.errors,found.closed,ms(found.p50),ms(found.p95),ms(found.max),ms(found.cadence),found.overlap])),'');
 // Trigger to save (#3652), per journey and per write.
 const writes=evidence.writes??[];
 out.push('## Trigger to save per journey (ms from the trigger)','');
 if(!writes.length) out.push('The evidence holds no timed write (recorded since #3652).','');
 else {
  out.push(table(['journey','writes','saved once','not saved','trigger to answer p50','max','trigger to save p50','p95','max'],savedByJourney(writes).map(found=>[found.journey,found.writes,found.saved,found.notSaved,ms(found.answerP50),ms(found.answerMax),ms(found.savedP50),ms(found.savedP95),ms(found.savedMax)])),'');
  out.push(details(`Every write (${writes.length}): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved`,
   table(['phase','journey','triggered','attempts','last answered','rows','saved'],writes.map((/** @type {any} */ write)=>[String(write.phase??'').split(':')[0],write.journey,ms(write.triggered),write.statuses.join(', '),ms(write.answered),write.rows??'not read',ms(write.saved)]))),'');
 }
 const across=cases.filter((/** @type {any} */ found)=>found.writes);
 if(across.length) out.push('## Writes across a failure after the candidate acknowledged one','',table(['case','first attempts (answer lost)','seen stored before retry','retries answered','effects read back (count each)'],across.map((/** @type {any} */ found)=>{
  const {lost,landed,answers,effects}=found.writes;
  return [found.label,`${lost.length} (${lost.map((/** @type {any} */ one)=>one?.lost?'lost':String(one)).join(', ')})`,Object.entries(landed??{}).map(([what,count])=>`${what} ${count}`).join(', '),
   answers?Object.entries(answers).map(([what,answer])=>`${what} ${typeof answer==='string'?answer:typeof answer==='object'&&answer!==null&&!Array.isArray(answer)?/** @type {any} */ (answer).status:JSON.stringify(answer)}`).join(', '):'',(effects??[]).map((/** @type {any} */ effect)=>`${effect.key}: ${effect.count}`).join('; ')];
 })),'');
 const load=loadByWindow(evidence,verdicts);
 if(load.length) {
  const share=(/** @type {any} */ found)=>`${found.name} ${found.share}${found.most!==null?` (${found.most})`:''}`;
  const loop=(/** @type {any} */ found)=>found?.reads?`${ms(found.most)} / ${ms(found.p99)} / ${found.busy??''}`:'';
  out.push('## Where the time goes: the host beside each failing window (#3755)','','Each CPU is a share of one CPU, the mean over the window and its most in any one second in brackets; the busiest four. A loop is the most it held a request up, its p99 (ms) and how busy it was (0 to 1).','',
   table(['window','failing journeys (longest wait ms)','busiest CPUs','A loop (most / p99 / busy)','probe thread loop'],load.map(found=>[found.window,found.failed.join(', ')||'(none failed)',found.cpu.slice(0,4).map(share).join('; '),loop(found.loops.A),loop(found.probes)])),'');
 }
 const slow=slowInFailedWindows(evidence,verdicts);
 if(slow.length) {
  const tried=(/** @type {any} */ found)=>found.upstreams.map((/** @type {any} */ one)=>`${one.to} ${ms(one.connect)||'–'} / ${ms(one.head)||'–'} / ${ms(one.answered)||'–'}`).join(' → ');
  out.push('## Where each slow request\'s time went (#5355)','','Every request over half the limit in a window whose continuity failed, from the gateway\'s own lines (ms). An upstream is its connection / head / end, in the order tried; an owner read is the one the page\'s own render made, `+` how long after the page reached the gateway.','',
   table(['window','journey','sent','waited','status','build','outside the gateway','in the gateway itself','upstreams','owner read'],slow.map(found=>[found.window,found.journey,ms(found.at),ms(found.waited),found.status,found.build,
    ...(found.missing?['','',`missing: ${found.missing}`]:[typeof found.took==='number'?ms(Math.max(0,found.waited-found.took)):'',ms(found.gateway),tried(found)]),
    found.ownerReads.map((/** @type {any} */ read)=>`${read.after===null?'':`+${read.after}: `}${read.status}, ${ms(read.took)} (gateway itself ${ms(read.gateway)}; ${tried(read)})`).join('; ')||'none'])),'');
 }
 // The database's own account (#3755): new sessions a second and its busiest statements, quiet, in the gate and over the run.
 const spans=[['before the probes','after 5 s with nothing asked'],['the gate\'s start','the gate\'s end'],['after 5 s with nothing asked','the run\'s end, before the probes stop']]
  .map(([from,to])=>databaseBetween(evidence.load?.database,from,to)).filter(Boolean);
 if(spans.length) {
  out.push('## The database\'s own account (#3755)','',table(['between','seconds','new sessions a second','commits a second','busiest statements (share of one CPU, calls, ms a call)'],spans.map(found=>[`${found.from} → ${found.to}`,found.seconds,found.sessions,found.commits,
   found.statements?found.statements.slice(0,4).map((/** @type {any} */ one)=>`${(one.ms/found.seconds/1000).toFixed(2)} ${one.who} ${one.calls}× ${(one.ms/Math.max(1,one.calls)).toFixed(1)} ms: ${one.query.slice(0,60)}`).join('; '):'unread'])),'');
 }
 return out.join('\n');
}

if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href) {
 const { readFileSync }=await import('node:fs');
 console.log(reportTables(JSON.parse(readFileSync(process.argv[2],'utf8'))));
}
