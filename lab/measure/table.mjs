// The runs of day.mjs as one Markdown table: presses, pages and words from the first run, waiting the middle of them all.
//   node lab/measure/table.mjs before-1.json,before-2.json,before-3.json [now-1.json,now-2.json,now-3.json]
import { readFileSync } from 'node:fs';
const read=list=>{ const runs=list.split(',').map(file=>JSON.parse(readFileSync(file,'utf8'))); const out=new Map();
 for(const one of runs.flat()) if(!one.failed) { const kept=out.get(one.n)??{...one,all:[]}; kept.all.push(one.waited); out.set(one.n,kept); }
 for(const one of out.values()) one.middle=one.all.sort((a,b)=>a-b)[Math.floor(one.all.length/2)]; return out; };
const before=read(process.argv[2]); const now=process.argv[3]?read(process.argv[3]):null;
const pair=(n,pick)=>{ const was=pick(before.get(n)); const is=now?.get(n)&&pick(now.get(n)); return is===undefined||is===null||is===was?`${was}`:`${was} → **${is}**`; };
console.log('| | Task | Presses | Page changes | Waiting, s | Words typed again | To remember or copy |\n|---|---|---|---|---|---|---|');
for(const [n,one] of [...before].sort(([a],[b])=>a-b)) console.log(`| ${n} | ${one.name} | ${pair(n,run=>run.presses)} | ${pair(n,run=>run.pages)} | ${pair(n,run=>run.middle)} | ${pair(n,run=>run.again?`${run.again} letters`:'0')} | ${(now?.get(n)??one).carried.join('; ')||'nothing'} |`);
