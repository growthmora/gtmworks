// The measured report of simultaneous Members opening Conversations and starting Agent Turns (#3080, #3104): the samples
// the browser workload took (tests/member-load.spec.ts) summed by load level, journey and stage, each journey's stages
// judged against the ticket's targets on that journey's own samples, and each level's delivery judged on the evidence the
// workload read (delivery.mjs). Pure: no clock, no browser, so tests/member-load.test.mjs checks every rule with numbers
// worked by hand, from the workload's evidence to the written report.

/** The report's format: a report without it was written before #3104 and is replayed, never read as judged (replay). */
export const format=2;

/**
 * The stages a Member's journey is timed by, in the order the report shows them; `target` is the p95 the ticket sets in
 * ms, null where it sets none (the Turn's start and the model's own time are reported, never judged: no provider target
 * is invented). Two waits before the send are reported beside them with no target: the page's own readiness (the message
 * box hydrated and writable, Send's handler in place) and the scripted press, which also holds the workload's own setup
 * waits (the Agent details awaited, the box filled), so a page whose controls wait behind its own requests shows in the
 * first, and the script's steps never pass for the page's.
 */
export const stages=[
 {key:'firstByte',label:'First byte',target:1000},
 {key:'messages',label:'First visible real messages',target:1000},
 {key:'details',label:'Agent details',target:1000},
 {key:'sendable',label:'Open to Send ready (the page)',target:null},
 {key:'ready',label:'Open to Send pressed (the script, its setup waits included)',target:null},
 {key:'ownDrawn',label:'Send to own message drawn',target:200},
 {key:'turnStart',label:'Send to actual Turn start',target:null},
 {key:'model',label:'Model time',target:null},
 {key:'replyDrawn',label:'Turn end to reply drawn',target:1000},
];

/**
 * The journeys a level is judged by, each on its own samples: the shared Team chat's open, and the Member's private
 * Conversation, opened, sent in and answered. The Team chat is only opened, so its private-only stages are not asked of it.
 */
export const journeys=[
 {key:'team',label:'Team chat',stages:['firstByte','messages']},
 {key:'private',label:'Private Conversation',stages:stages.map(stage=>stage.key)},
];
const stageOf=key=>stages.find(stage=>stage.key===key);

/** The nearest-rank percentile of numbers sorted ascending: the smallest value at least p% of them do not exceed. */
const rank=(sorted,p)=>sorted.length?sorted[Math.max(0,Math.ceil(p/100*sorted.length)-1)]:null;

/**
 * One journey's stage summed: how many were measured, their p50 and p95, how many failed, timed out or could not be
 * measured, and the verdict. One sample that failed or timed out fails it whatever the p95 of the rest, since that open or
 * Turn never came, a stage with no target too. A judged stage fails when its p95 is not under the target; otherwise it
 * is `inconclusive` with fewer measured samples than asked (none measured included: its p50 and p95 null, never 0), and
 * passes. A stage with no target is `reported`, or `unavailable` with nothing measured. The samples of the one read the
 * workload holds back on purpose (`delayed`, the recovery check) are counted apart and judged by what the page drew after,
 * not by their time.
 */
function stageReport(stage,all,minimum) {
 const samples=all.filter(sample=>!sample.delayed);
 const measured=samples.filter(sample=>sample.state==='ok').map(sample=>sample.ms).sort((a,b)=>a-b);
 const count=state=>samples.filter(sample=>sample.state===state).length;
 const failed=count('failed'); const timedOut=count('timedOut'); const unavailable=count('unavailable');
 const p50=rank(measured,50); const p95=rank(measured,95);
 const verdict=failed||timedOut?'fail'
  :stage.target===null?(p95===null?'unavailable':'reported')
  :p95!==null&&p95>=stage.target?'fail':measured.length<minimum?'inconclusive':'pass';
 return {samples:samples.length,measured:measured.length,p50,p95,failed,timedOut,unavailable,delayed:all.length-samples.length,target:stage.target,verdict};
}

/** How samples were taken, so cold and warm, live and replayed, held back and failed ones stay told apart (a held-back one is counted only as that). */
function tagsOf(samples) {
 const count=test=>samples.filter(test).length;
 return {cold:count(sample=>sample.cold===true),warm:count(sample=>sample.cold===false),live:count(sample=>sample.mode==='live'),replayed:count(sample=>sample.mode==='replayed'),
  delayed:count(sample=>sample.delayed===true),failed:count(sample=>!sample.delayed&&sample.state==='failed'),timedOut:count(sample=>!sample.delayed&&sample.state==='timedOut'),
  unavailable:count(sample=>!sample.delayed&&sample.state==='unavailable')};
}

/** Why one stage of a journey keeps its level from passing, or null. */
function stageReason(journey,stage,got,minimum) {
 const at={journey:journey.key,stage:stage.key,label:`${journey.label}, ${stage.label}`,p95:got.p95,target:stage.target};
 if(got.verdict==='fail') return {...at,verdict:'fail',why:got.failed||got.timedOut?[got.failed&&`${got.failed} failed`,got.timedOut&&`${got.timedOut} timed out`].filter(Boolean).join(', '):`p95 ${got.p95} ms is not under ${stage.target} ms`};
 if(got.verdict==='inconclusive') return {...at,verdict:'inconclusive',why:got.measured?`${got.measured} measured of the ${minimum} asked`:'nothing measured'};
 return null;
}

/** One journey's report from a level's samples: its stages, tags, the reasons it did not pass, and its verdict. */
function journeyReport(journey,samples,minimum) {
 const own=samples.filter(sample=>sample.kind===journey.key);
 const summed=Object.fromEntries(journey.stages.map(key=>[key,stageReport(stageOf(key),own.filter(sample=>sample.stage===key),minimum)]));
 const reasons=journey.stages.map(key=>stageReason(journey,stageOf(key),summed[key],minimum)).filter(Boolean);
 return {label:journey.label,stages:summed,tags:tagsOf(own),reasons,verdict:verdictOf(reasons)};
}

const verdictOf=reasons=>reasons.some(reason=>reason.verdict==='fail')?'fail':reasons.length?'inconclusive':'pass';

/** One load level's journeys from its samples, each judged against `minimum` measured samples (1 when not given). */
export function levelReport({level,samples},minimum=1) {
 return {level,journeys:Object.fromEntries(journeys.map(journey=>[journey.key,journeyReport(journey,samples,minimum)]))};
}

const deliveryLabel='Exactly-once delivery, audience and order';
/** A level's delivery as the workload judged it (delivery.mjs deliveryEvidence); a level with none taken is inconclusive. */
const deliveryOf=level=>level.delivery??{verdict:'inconclusive',faults:[],missing:[{viewer:null,conversation:null,source:null,reason:'no delivery evidence taken'}]};

/** The views and Engine reads a level's delivery check did not have, each with why. */
const missingText=delivery=>delivery.missing.map(each=>each.viewer?`${each.viewer}'s ${each.source==='engine'?'Engine read':'view'} of ${each.conversation}: ${each.reason}`:each.reason).join('; ');
/** Why the level's delivery keeps it from passing: each kind of verified fault fails it, missing evidence leaves it inconclusive, never proven lost. */
function deliveryReasons(delivery) {
 const reasons=[];
 if(delivery.faults.length) {
  const counts=new Map(); for(const fault of delivery.faults) counts.set(fault.kind,(counts.get(fault.kind)??0)+1);
  reasons.push({journey:null,stage:'delivery',label:deliveryLabel,p95:null,target:null,verdict:'fail',why:[...counts].map(([kind,count])=>`${count} ${kind}`).join(', ')});
 }
 if(delivery.missing.length) reasons.push({journey:null,stage:'delivery',label:deliveryLabel,p95:null,target:null,verdict:'inconclusive',
  why:`not verified: ${missingText(delivery)}`});
 return reasons;
}

/**
 * The whole run's report: each level's journeys, delivery, stop and verdict in the order the ramp took them; the highest
 * level that passed with every level below it passing too (null when the first did not); and the first condition unmet,
 * lowest level first. A level passes when every journey passed (each judged stage on at least `minimum` measured samples
 * of that journey, none failed), its delivery was verified on every required view, and nothing stopped it. It fails on a
 * verified miss (a stage's p95, a failed or timed-out sample, or a message lost, duplicated, misrouted or out of order),
 * even beside missing evidence; otherwise missing evidence (too few samples, a view or Engine read not had, a stop) leaves
 * it inconclusive, which certifies neither it nor any level above it. A level's `unmet` is its first failing condition,
 * or its first inconclusive one when nothing failed: the same reason the report names first.
 */
export function runReport({levels,minimum}) {
 const reported=levels.map(level=>{
  const {journeys:judged}=levelReport(level,minimum);
  const delivery=deliveryOf(level);
  const reasons=[
   ...(level.stopped?[{journey:null,stage:'stopped',label:'The workload',p95:null,target:null,verdict:'inconclusive',why:`stopped: ${level.stopped}`}]:[]),
   ...Object.values(judged).flatMap(journey=>journey.reasons),
   ...deliveryReasons(delivery),
  ];
  const verdict=verdictOf(reasons);
  const unmet=reasons.find(reason=>reason.verdict==='fail')??reasons[0]??null;
  return {level:level.level,journeys:judged,delivery,stopped:level.stopped??null,...(level.resources?{resources:level.resources}:{}),...(level.notes?{notes:level.notes}:{}),
   verdict,passed:verdict==='pass',reasons,unmet};
 });
 const failedAt=reported.findIndex(level=>!level.passed);
 const passing=failedAt<0?reported:reported.slice(0,failedAt);
 const first=reported.find(level=>level.unmet);
 return {format,minimum,levels:reported,highestPassed:passing.at(-1)?.level??null,firstUnmet:first?{level:first.level,...first.unmet}:null};
}

// An old report's faults: one it found as lost may be a page that never finished its read (the old check kept that empty
// view), so it is a note, not a verified fault; a row drawn twice, to the wrong reader or out of order was drawn, and fails.
const legacyDelivery=(faults,why)=>{
 const shown=faults.filter(fault=>fault.kind!=='lost'); const lost=faults.length-shown.length;
 return {verdict:shown.length?'fail':'inconclusive',faults:shown,
  missing:[{viewer:null,conversation:null,source:null,reason:why},...(lost?[{viewer:null,conversation:null,source:null,reason:`${lost} lost by its own check, which kept a page that never finished its read as an empty one, so not verified`}]:[])]};
};
/**
 * A report written before #3104 (no `format`), judged again from the samples it kept, journey by journey, its measurements
 * untouched. It kept no record of which views and Engine reads its delivery check had, so its delivery is not verified:
 * a level it passed is inconclusive here, never upgraded; a row it saw drawn twice, misrouted or out of order still fails it,
 * while what it called lost is a note, since its check could not tell a page that never read from an empty one. A report of this format is
 * answered as it is. `comparable` says whether its levels' verdicts can be set beside a new report's.
 */
export function replay(report) {
 // A report of this format keeps what it says of itself: one replayed already stays not comparable, with its limits.
 if(report.format===format) return {...report,comparable:report.comparable??true,limits:report.limits??[]};
 const minimum=Number(/(\d+) measured samples asked/.exec(report.environment?.ramp??'')?.[1]??1);
 const samples=report.samples??[];
 const why='written before #3104, which records each view and Engine read the delivery check had: its delivery is not verified';
 const levels=report.levels.map(level=>({level:level.level,samples:samples.filter(sample=>sample.level===level.level),stopped:level.stopped??null,notes:level.notes??[],
  delivery:legacyDelivery(level.faults??[],why)}));
 return {...runReport({levels,minimum}),environment:report.environment,comparable:false,
  limits:[why,...(samples.length?[]:['it kept no samples: no journey can be judged from it'])]};
}

const side=got=>got?{p50:got.p50,p95:got.p95,verdict:got.verdict}:null;
/**
 * Two runs' reports side by side, level by level: each level's verdict, and each journey's stages with each side's p50,
 * p95 and verdict and the p95's change. A report written before #3104 is replayed first, its levels marked not comparable.
 */
export function compare(before,after) {
 const was=replay(before); const now=replay(after);
 const levels=[...new Set([...was.levels,...now.levels].map(level=>level.level))].sort((a,b)=>a-b);
 const at=(run,level)=>run.levels.find(each=>each.level===level);
 const verdict=(run,level)=>at(run,level)?{verdict:at(run,level).verdict,comparable:run.comparable}:null;
 return {
  levels:levels.map(level=>({level,before:verdict(was,level),after:verdict(now,level)})),
  stages:levels.flatMap(level=>journeys.flatMap(journey=>journey.stages.map(key=>{
   const one=side(at(was,level)?.journeys[journey.key]?.stages[key]);
   const two=side(at(now,level)?.journeys[journey.key]?.stages[key]);
   return {level,journey:journey.key,stage:key,label:`${journey.label}, ${stageOf(key).label}`,before:one,after:two,p95Change:one?.p95!=null&&two?.p95!=null?two.p95-one.p95:null};
  }))),
  limits:[...was.limits.map(limit=>`before: ${limit}`),...now.limits.map(limit=>`after: ${limit}`)],
 };
}

const ms=value=>value===null||value===undefined?'unavailable':`${value} ms`;
const members=count=>`${count} Member${count===1?'':'s'}`;
const levelCell=got=>got?got.comparable?got.verdict:`${got.verdict} (not comparable)`:'not run';
/** The comparison as Markdown: the levels' verdicts, then every journey's stages. */
export function compareMarkdown(before,after) {
 const rows=compare(before,after);
 const cell=got=>got?.p95==null?'unavailable':`${got.p95} ms (${got.verdict})`;
 const change=value=>value===null?'unavailable':`${value>0?'+':''}${value} ms`;
 return [...rows.limits.map(limit=>`- ${limit}`),...(rows.limits.length?['']:[]),
  '| Members | Verdict before | Verdict after |','| --- | --- | --- |',...rows.levels.map(row=>`| ${row.level} | ${levelCell(row.before)} | ${levelCell(row.after)} |`),'',
  '| Members | Journey, stage | p95 before | p95 after | Change |','| --- | --- | --- | --- | --- |',
  ...rows.stages.map(row=>`| ${row.level} | ${row.label} | ${cell(row.before)} | ${cell(row.after)} | ${change(row.p95Change)} |`)].join('\n');
}

const deliveryLine=delivery=>delivery.verdict==='verified'?'verified: every message and reply drawn once, to its readers only, in order, on every required view and Engine read'
 :[delivery.faults.length&&`failed: ${delivery.faults.map(fault=>`${fault.kind} ${fault.marker||'rows'} (${fault.viewer}, ${fault.conversation}: ${fault.detail})`).join('; ')}`,
  delivery.missing.length&&`not verified (inconclusive, no loss proven): ${missingText(delivery)}`].filter(Boolean).join('; ');

/** The run's report as Markdown: where and how it ran, then each level's journeys, samples, delivery, resources and stop. */
export function markdown(run) {
 const out=['# Simultaneous Members opening Conversations and starting Agent Turns',''];
 for(const [key,value] of Object.entries(run.environment??{})) out.push(`- ${key}: ${typeof value==='string'?value:JSON.stringify(value)}`);
 for(const limit of run.limits??[]) out.push(`- not comparable: ${limit}`);
 out.push('',run.highestPassed===null?'Highest level that passed, with every level below it: **none**':`Highest level that passed, with every level below it: **${members(run.highestPassed)}**`);
 out.push(run.firstUnmet?`First condition unmet: **${members(run.firstUnmet.level)}, ${run.firstUnmet.label}** (${run.firstUnmet.verdict}): ${run.firstUnmet.why}`:'First condition unmet: **none**');
 for(const level of run.levels) {
  out.push('',`## ${members(level.level)} at once: ${level.verdict}`);
  for(const journey of journeys) {
   const got=level.journeys[journey.key];
   out.push('',`### ${got.label}: ${got.verdict}`,'',
    '| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |','| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
   for(const key of journey.stages) {
    const stage=stageOf(key); const one=got.stages[key];
    out.push(`| ${stage.label} | ${one.samples} | ${one.measured} | ${ms(one.p50)} | ${ms(one.p95)} | ${stage.target===null?'none set':`< ${stage.target} ms`} | ${one.failed} | ${one.timedOut} | ${one.unavailable} | ${one.verdict} |`);
   }
   const tags=got.tags;
   out.push('',`- samples: ${tags.cold} cold, ${tags.warm} warm; ${tags.live} live, ${tags.replayed} replayed; ${tags.delayed} held back on purpose; ${tags.failed} failed, ${tags.timedOut} timed out, ${tags.unavailable} unavailable`);
  }
  out.push('',`- delivery: ${deliveryLine(level.delivery)}`);
  if(level.resources) out.push(`- resources: ${Object.entries(level.resources).map(([key,value])=>`${key} ${value}`).join(', ')}`);
  for(const note of level.notes??[]) out.push(`- ${note}`);
  if(level.stopped) out.push(`- stopped: ${level.stopped}`);
  for(const reason of level.reasons) out.push(`- ${reason.verdict==='fail'?'failed':'inconclusive'}: ${reason.label}: ${reason.why}`);
 }
 return `${out.join('\n')}\n`;
}
