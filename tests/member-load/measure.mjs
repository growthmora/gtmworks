// The measured report of simultaneous Members opening Conversations and starting Agent Turns (#3080): the samples the
// browser workload took (tests/member-load.spec.ts) summed by load level and stage, each stage's p95 judged against the
// ticket's target. Pure: no clock, no browser, so tests/member-load.test.mjs checks every rule with numbers worked by hand.

/**
 * The stages a Member's journey is timed by, in the order the report shows them; `target` is the p95 the ticket sets in
 * ms, null where it sets none (the Turn's start and the model's own time are reported, never judged: no provider target
 * is invented). The time from opening the Member's Conversation until its Send can be pressed is reported beside them:
 * the ticket sets it no target, and a page whose controls wait behind its own requests shows there.
 */
export const stages=[
 {key:'firstByte',label:'First byte',target:1000},
 {key:'messages',label:'First visible real messages',target:1000},
 {key:'details',label:'Agent details',target:1000},
 {key:'ready',label:'Open to Send pressable',target:null},
 {key:'ownDrawn',label:'Send to own message drawn',target:200},
 {key:'turnStart',label:'Send to actual Turn start',target:null},
 {key:'model',label:'Model time',target:null},
 {key:'replyDrawn',label:'Turn end to reply drawn',target:1000},
];

/** The nearest-rank percentile of numbers sorted ascending: the smallest value at least p% of them do not exceed. */
const rank=(sorted,p)=>sorted.length?sorted[Math.max(0,Math.ceil(p/100*sorted.length)-1)]:null;

/**
 * One stage's samples summed: how many were measured, their p50 and p95, how many failed, timed out or could not be
 * measured, and the verdict. A stage with nothing measured is `unavailable` (its p50 and p95 null, never 0); one sample
 * that failed or timed out fails it whatever the p95 of the rest, since that open or Turn never came, a stage with no
 * target too; otherwise a stage with no target is `reported`. The samples of the one read the workload holds back on
 * purpose (`delayed`, the recovery check) are counted apart and judged by what the page drew after, not by their time.
 */
function stageReport(stage,all) {
 const samples=all.filter(sample=>!sample.delayed);
 const measured=samples.filter(sample=>sample.state==='ok').map(sample=>sample.ms).sort((a,b)=>a-b);
 const count=state=>samples.filter(sample=>sample.state===state).length;
 const failed=count('failed'); const timedOut=count('timedOut'); const unavailable=count('unavailable');
 const p50=rank(measured,50); const p95=rank(measured,95);
 const verdict=failed||timedOut?'fail':p95===null?'unavailable':stage.target===null?'reported':p95<stage.target?'pass':'fail';
 return {samples:samples.length,measured:measured.length,p50,p95,failed,timedOut,unavailable,delayed:all.length-samples.length,target:stage.target,verdict};
}

/** One load level's report from its samples. */
export function levelReport({level,samples}) {
 return {level,stages:Object.fromEntries(stages.map(stage=>[stage.key,stageReport(stage,samples.filter(sample=>sample.stage===stage.key))]))};
}

const deliveryLabel='Exactly-once delivery, audience and order';

/**
 * Why a level did not pass, as the first reason in the report's order: its stop, then its stages, then its delivery. A
 * stage with no target that has nothing measured is reported unavailable and stops nothing; one that failed does.
 */
function unmetOf(level,minimum) {
 if(level.stopped) return {stage:'stopped',label:'The workload',p95:null,target:null,why:`stopped: ${level.stopped}`};
 for(const stage of stages) {
  const got=level.stages[stage.key];
  if(got.verdict==='fail'||(got.verdict==='unavailable'&&stage.target!==null)) {
   const why=got.failed||got.timedOut?[got.failed&&`${got.failed} failed`,got.timedOut&&`${got.timedOut} timed out`].filter(Boolean).join(', ')
    :got.p95===null?'unavailable':`p95 ${got.p95} ms is not under ${stage.target} ms`;
   return {stage:stage.key,label:stage.label,p95:got.p95,target:stage.target,why};
  }
  if(stage.target!==null&&got.measured<minimum) return {stage:stage.key,label:stage.label,p95:got.p95,target:stage.target,why:`${got.measured} measured of the ${minimum} asked`};
 }
 if(level.faults.length) {
  const counts=new Map(); for(const fault of level.faults) counts.set(fault.kind,(counts.get(fault.kind)??0)+1);
  return {stage:'delivery',label:deliveryLabel,p95:null,target:null,why:[...counts].map(([kind,count])=>`${count} ${kind}`).join(', ')};
 }
 return null;
}

/**
 * The whole run's report: each level's stages, faults, stop and verdict in the order the ramp took them; the highest
 * level that passed with every level below it passing too (null when the first did not); and the first target unmet,
 * lowest level first and in the stages' order. A level passes when every judged stage passed on at least `minimum`
 * measured samples, no stage failed, nothing was lost, duplicated, misrouted or out of order, and nothing stopped it.
 */
export function runReport({levels,minimum}) {
 const reported=levels.map(level=>{
  const {stages:summed}=levelReport(level);
  const done={level:level.level,stages:summed,faults:level.faults??[],stopped:level.stopped??null,tags:tagsOf(level.samples),...(level.resources?{resources:level.resources}:{}),...(level.notes?{notes:level.notes}:{})};
  const unmet=unmetOf(done,minimum);
  return {...done,passed:unmet===null,unmet};
 });
 const failedAt=reported.findIndex(level=>!level.passed);
 const passing=failedAt<0?reported:reported.slice(0,failedAt);
 const first=reported.find(level=>level.unmet);
 return {levels:reported,highestPassed:passing.at(-1)?.level??null,firstUnmet:first?{level:first.level,...first.unmet}:null};
}

/** How a level's samples were taken, so cold and warm, live and replayed, held back and failed ones stay told apart (a held-back one is counted only as that). */
function tagsOf(samples) {
 const count=test=>samples.filter(test).length;
 return {cold:count(sample=>sample.cold===true),warm:count(sample=>sample.cold===false),live:count(sample=>sample.mode==='live'),replayed:count(sample=>sample.mode==='replayed'),
  delayed:count(sample=>sample.delayed===true),failed:count(sample=>!sample.delayed&&sample.state==='failed'),timedOut:count(sample=>!sample.delayed&&sample.state==='timedOut'),
  unavailable:count(sample=>!sample.delayed&&sample.state==='unavailable')};
}

const side=got=>got?{p50:got.p50,p95:got.p95,verdict:got.verdict}:null;
/** Two runs' reports side by side, level by level and stage by stage: each side's p50, p95 and verdict, and the p95's change. */
export function compare(before,after) {
 const levels=[...new Set([...before.levels,...after.levels].map(level=>level.level))].sort((a,b)=>a-b);
 return levels.flatMap(level=>stages.map(stage=>{
  const was=side(before.levels.find(each=>each.level===level)?.stages[stage.key]);
  const now=side(after.levels.find(each=>each.level===level)?.stages[stage.key]);
  return {level,stage:stage.key,label:stage.label,before:was,after:now,p95Change:was?.p95!=null&&now?.p95!=null?now.p95-was.p95:null};
 }));
}

const ms=value=>value===null||value===undefined?'unavailable':`${value} ms`;
const members=count=>`${count} Member${count===1?'':'s'}`;
/** The comparison as a Markdown table. */
export function compareMarkdown(before,after) {
 const cell=got=>got?.p95==null?'unavailable':`${got.p95} ms (${got.verdict})`;
 const change=value=>value===null?'unavailable':`${value>0?'+':''}${value} ms`;
 return ['| Members | Stage | p95 before | p95 after | Change |','| --- | --- | --- | --- | --- |',
  ...compare(before,after).map(row=>`| ${row.level} | ${row.label} | ${cell(row.before)} | ${cell(row.after)} | ${change(row.p95Change)} |`)].join('\n');
}

/** The run's report as Markdown: where and how it ran, then each level's stages, samples, delivery, resources and stop. */
export function markdown(run) {
 const out=['# Simultaneous Members opening Conversations and starting Agent Turns',''];
 for(const [key,value] of Object.entries(run.environment??{})) out.push(`- ${key}: ${typeof value==='string'?value:JSON.stringify(value)}`);
 out.push('',run.highestPassed===null?'Highest level that passed: **none**':`Highest level that passed: **${members(run.highestPassed)}**`);
 out.push(run.firstUnmet?`First target unmet: **${members(run.firstUnmet.level)}, ${run.firstUnmet.label}**: ${run.firstUnmet.why}`:'First target unmet: **none**');
 for(const level of run.levels) {
  out.push('',`## ${members(level.level)} at once: ${level.passed?'passed':'not passed'}`,'',
   '| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |','| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for(const stage of stages) {
   const got=level.stages[stage.key];
   out.push(`| ${stage.label} | ${got.samples} | ${got.measured} | ${ms(got.p50)} | ${ms(got.p95)} | ${stage.target===null?'none set':`< ${stage.target} ms`} | ${got.failed} | ${got.timedOut} | ${got.unavailable} | ${got.verdict} |`);
  }
  const tags=level.tags;
  out.push('',`- samples: ${tags.cold} cold, ${tags.warm} warm; ${tags.live} live, ${tags.replayed} replayed; ${tags.delayed} held back on purpose; ${tags.failed} failed, ${tags.timedOut} timed out, ${tags.unavailable} unavailable`);
  out.push(`- delivery: ${level.faults.length?level.faults.map(fault=>`${fault.kind} ${fault.marker} (${fault.viewer}, ${fault.conversation}: ${fault.detail})`).join('; '):'every message and reply drawn once, to its readers only, in order'}`);
  if(level.resources) out.push(`- resources: ${Object.entries(level.resources).map(([key,value])=>`${key} ${value}`).join(', ')}`);
  for(const note of level.notes??[]) out.push(`- ${note}`);
  if(level.stopped) out.push(`- stopped: ${level.stopped}`);
  if(level.unmet) out.push(`- not passed: ${level.unmet.label}: ${level.unmet.why}`);
 }
 return `${out.join('\n')}\n`;
}
