// The answers of the probe of a summary written before it is needed (run.sh beside it): what the Engine that writes ahead did beside
// the one that does not, and whether a prepared summary left the session's rows as an inline one does, read as gtmworks reads
// them (lib/compaction-carrier.mjs). It exits non-zero when an answer is not as recorded in docs/engine-probes/prepared-summary.md.
import {readFileSync} from 'node:fs';
import {liveRows,summaryIn} from '../../../lib/compaction-carrier.mjs';

const [ahead,inline]=process.argv.slice(2).map(file=>JSON.parse(readFileSync(file,'utf8')));
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const chat=(run,name)=>run.chats.find(one=>one.name===name);
const longest=calls=>Math.max(...calls.slice(1).map((at,index)=>at-calls[index]));
const onlyCompaction=(run,name)=>{ const all=chat(run,name).attempts.filter(one=>one.commit_status==='committed'); if(all.length!==1) { console.log(`ANSWER CHANGED ${run.mode} ${name}: ${all.length} compactions, one recorded`); process.exit(1); } return all[0]; };

answer('S1 seconds a compaction waits for its summary, and a summary call may take',[ahead.limits,inline.limits],[{wait:900,call:1200},{wait:900,call:1200}]);

for(const name of ['slow','quick']) {
 const [first,second]=[onlyCompaction(ahead,name),onlyCompaction(inline,name)];
 console.log(`   ${name}: the compaction took ${first.total_duration_ms} ms written ahead, ${second.total_duration_ms} ms inline; the longest time between two calls ${longest(chat(ahead,name).calls)} ms, ${longest(chat(inline,name).calls)} ms`);
 answer(`S2 ${name}: the summary was a prepared one, written ahead and inline`,[first.prepared_summary,second.prepared_summary],[true,false]);
 answer(`S2 ${name}: a fallback text stood for a summary`,[first.fallback_used,second.fallback_used],[false,false]);
}
const {passes,calls}=chat(ahead,'slow');
const adopted=passes.findIndex(one=>one.what==='splice hit');
const during=calls.filter(at=>at>passes[0].at&&at<passes[1].at).length;
console.log(`   slow: ${during} calls went to the model while the summary was written`);
answer('S3 slow: what the Engine did, up to the adoption',passes.slice(0,adopted+1).map(one=>one.what),['pass started','pass completed','splice hit']);
answer('S3 slow: the Turn went on making calls meanwhile',during>=2,true);
answer('S3 slow: its compaction waited for nothing',onlyCompaction(ahead,'slow').total_duration_ms<1000&&onlyCompaction(inline,'slow').total_duration_ms>=3000,true);
const quick=chat(ahead,'quick').passes.map(one=>one.what);
answer('S4 quick: a compaction that comes first waits for the one being written',quick.slice(0,quick.indexOf('splice hit')+1),['pass started','waiting for the running pass','pass completed','splice hit']);

// What a Conversation's rows say to gtmworks. Where the kept rows begin is not compared: a prepared summary stands for the rows there were when
// it was started, so a few more recent ones stay whole.
const words=text=>(typeof text==='string'?text:JSON.stringify(text)??'').replace(/[0-9a-f-]{36}/g,'<chat>').slice(0,60);
const rowsOf=run=>name=>{
 const rows=chat(run,name).rows, live=liveRows(rows);
 return {
  people:live.filter(row=>row.role==='user'&&row.display_kind!=='hidden').map(row=>words(row.content)),
  answers:live.filter(row=>row.role==='assistant'&&words(row.content)).map(row=>words(row.content)),
  carriers:live.flatMap((row,at)=>row.carried===undefined?[]:[{role:row.role,kind:row.display_kind??null,summary:!!summaryIn(rows[at].content),restates:rows[at].content.includes('[STILL IN PROGRESS'),
   absorbed:JSON.parse(rows[at].absorbed_message_uids??'[]').map(uid=>uid===chat(run,name).request?'the request':uid),fields:Object.keys(rows[at]).toSorted().join()}]),
 };
};
for(const name of ['slow','quick']) {
 const [first,second]=[rowsOf(ahead)(name),rowsOf(inline)(name)];
 answer(`S5 ${name}: the same rows for gtmworks, written ahead and inline`,JSON.stringify(first)===JSON.stringify(second),true);
 if(JSON.stringify(first)!==JSON.stringify(second)) console.log(JSON.stringify([first,second],null,1));
 answer(`S5 ${name}: the summary's carrier`,first.carriers.map(({fields:_,...rest})=>rest),[name==='slow'?{role:'user',kind:null,summary:true,restates:true,absorbed:['the request']}:{role:'assistant',kind:null,summary:true,restates:false,absorbed:[]}]);
 answer(`S5 ${name}: each message a person sent is there once`,[first.people.length,new Set(first.people).size],name==='slow'?[1,1]:[19,19]);
 answer(`S5 ${name}: each answer is there once`,[first.answers.length,new Set(first.answers).size],name==='slow'?[1,1]:[19,19]);
}
if(bad) { console.error(`PROBE FAILED: ${bad} answer(s) are not as recorded`); process.exit(1); }
console.log('every answer is as recorded');
