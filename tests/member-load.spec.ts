import { test, expect, freshSeed } from './fresh-seed';
import { ramp } from './member-load/guard.mjs';
import { runWorkload, writers, type Fault } from './member-load/workload';

// #3080: simultaneous Members opening Conversations and starting Agent Turns, measured (tests/member-load/workload.ts).
// On the lane's fake Engine this file is the deterministic coverage a pull request runs: one Member, then three at once,
// a few samples each, and only what cannot be flaky is checked: every message and reply drawn exactly once, to its readers
// only and in order, the delayed read recovered, every Turn begun and ended, and a deliberately delayed or missing event
// failing the measure it belongs to (a time at least the delay put in, never a time under a limit). The measured run, with
// its 20 samples per level and the pinned Engine, is `node scripts/member-load.mjs` (docs/measurements/member-load.md),
// which sets the MEMBER_LOAD_ variables read here. Its report is written whether or not the targets are met.
const env=process.env;
const engine=env.MEMBER_LOAD_ENGINE==='pinned'?'pinned':'fake';
const out=env.MEMBER_LOAD_OUT??'playwright-report/member-load';
const base={engine,modelMs:Number(env.MEMBER_LOAD_MODEL_MS??1500),maxErrors:Number(env.MEMBER_LOAD_MAX_ERRORS??3),...(env.MEMBER_LOAD_MAX_LOAD?{maxLoad:Number(env.MEMBER_LOAD_MAX_LOAD)}:{}),levelLimitMs:Number(env.MEMBER_LOAD_LEVEL_SECONDS??900)*1000,out} as const;
const fault=(text:string):Fault=>{
 if(!text||text==='none') return {};
 if(text==='drop-start') return {dropStart:true};
 const [kind,ms]=text.split(':');
 if(kind==='delay-end'&&Number(ms)>0) return {delayEndMs:Number(ms)};
 if(kind==='delay-read'&&Number(ms)>0) return {delayReadMs:Number(ms)};
 throw new Error(`MEMBER_LOAD_FAULT is none, drop-start, delay-end:<ms> or delay-read:<ms>: ${text}`);
};

test.describe.configure({mode:'serial'});
test.beforeEach(async({},testInfo)=>{ freshSeed(testInfo,true); });

test('Members at once: every message and reply drawn once, to its readers, in order, and the report written',async({browser})=>{
 const levels=ramp(env.MEMBER_LOAD_LEVELS??'1,3',{members:writers.length});
 const samples=Number(env.MEMBER_LOAD_SAMPLES??3);
 test.setTimeout(Number(env.MEMBER_LOAD_TIMEOUT_SECONDS??600)*1000);
 const given=fault(env.MEMBER_LOAD_FAULT??''); const name=env.MEMBER_LOAD_NAME??`member-load-${engine}`;
 const report=await runWorkload(browser,{...base,levels,samples,fault:given,recovery:true,name,...(env.MEMBER_LOAD_BASELINE?{baseline:env.MEMBER_LOAD_BASELINE}:{})});
 console.log(`member-load report: ${out}/${name}.md; highest level passed: ${report.highestPassed??'none'}; first target unmet: ${report.firstUnmet?`${report.firstUnmet.level} Members, ${report.firstUnmet.label}: ${report.firstUnmet.why}`:'none'}`);
 for(const level of report.levels) {
  expect(level.faults,`${level.level} Members: lost, duplicated, misrouted or disordered work`).toEqual([]);
  if(Object.keys(given).length) continue;
  for(const stage of ['ownDrawn','turnStart','replyDrawn'] as const) {
   expect(level.stages[stage].failed+level.stages[stage].timedOut,`${level.level} Members: ${stage} never came`).toBe(0);
  }
 }
});

// The workload's own check: a fault put in on purpose fails the stage it belongs to, and the stages it does not touch stay
// clean. A held message read also holds the reply's final row, which comes from that read, so it fails both its stages.
// Always on the deterministic fake Engine: the pinned run (scripts/member-load.mjs) runs the first test alone, and puts a
// fault in with MEMBER_LOAD_FAULT. It proves the measure, not capacity, so the machine's load average does not stop it:
// on a shared CI runner that hard stop ended it after one of its two rounds (the error, memory and time stops remain).
test('a deliberately delayed or missing event fails the right measure',async({browser})=>{
 test.setTimeout(300000);
 const once=(name:string,given:Fault)=>{ freshSeed(test.info(),true); return runWorkload(browser,{...base,engine:'fake',maxLoad:Infinity,levels:[1],samples:2,fault:given,recovery:false,name:`member-load-fault-${name}`}); };
 // The end of each Turn held 1.5 s on its way to the page: Turn end to reply drawn takes at least that, and fails.
 const late=(await once('delay-end',{delayEndMs:1500})).levels[0].stages;
 expect(late.replyDrawn.measured).toBe(2);
 expect(late.replyDrawn.p50).toBeGreaterThanOrEqual(1500);
 expect(late.replyDrawn.verdict).toBe('fail');
 expect(late.turnStart.failed+late.turnStart.timedOut).toBe(0);
 // Every Turn's start removed before the page sees it: the Turn still ends and its reply is drawn, yet its start is
 // missing, never 0, and that stage fails though it has no target.
 const startless=await once('drop-start',{dropStart:true});
 const missing=startless.levels[0].stages;
 expect(missing.turnStart.measured).toBe(0);
 expect(missing.turnStart.failed).toBe(2);
 expect(missing.turnStart.p95).toBeNull();
 expect(missing.turnStart.verdict).toBe('fail');
 expect(missing.replyDrawn.failed+missing.replyDrawn.timedOut).toBe(0);
 expect(startless.levels[0].faults).toEqual([]);
 // The Conversation's messages read held 1.5 s: a cold open, with nothing kept in the tab, draws its first real messages
 // at least that late, and the stage fails. The reply, read again after the Turn's end, is drawn that late too.
 const slow=await once('delay-read',{delayReadMs:1500});
 const coldOpen=slow.samples.find(sample=>sample.kind==='private'&&sample.cold&&sample.stage==='messages');
 expect(coldOpen?.ms).toBeGreaterThanOrEqual(1500);
 expect(slow.levels[0].stages.messages.verdict).toBe('fail');
 expect(slow.levels[0].stages.turnStart.failed+slow.levels[0].stages.turnStart.timedOut).toBe(0);
});
