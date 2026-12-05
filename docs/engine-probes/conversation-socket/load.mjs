// Load of #1473: the Engine's dashboard process, where a Conversation's socket sessions run (`source: tui`), measured with
// 1, 4 and 8 Conversations running Turns at once. The Turns are driven through gtmworks's own socket holder
// (lib/engine/turns.mjs), on one socket, as the web server drives them. Each Turn calls one tool and its reply is held by
// the fake model for HOLD seconds (`DELAY`), so the Turns overlap; the round ends when all of them ended. The dashboard
// process is found by the port it listens on (9119) inside the Engine's container, and read from /proc there: its CPU
// time over the round (as a share of one core) and its resident memory, the most seen in samples every 250 ms, and once
// more 10 s after the round, idle. Run it with load.sh beside it.
import {randomUUID} from 'node:crypto';
import {engine,main,must,manage,makeProfile,sleep,docker,cores} from '../engine-stack/engine.mjs';
import {openTurns,sendTurn,turnEvents,forgetTurns} from '../../../lib/engine/turns.mjs';

const PROFILE='chat';
const HOLD=Number(process.env.HOLD??8);
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage,profile:PROFILE};
const say=line=>console.log(line);
// As the Engine's own user (10000): root in the container may not read another user's open files.
const inEngine=script=>docker('exec','-u','10000',engine.container,'sh','-c',script);

// The pid listening on the management port: the socket inode of port 9119 (hex 239F) in /proc/net/tcp, then the
// process holding it. A kernel without IPv6 has no tcp6.
function dashboardPid() {
 return inEngine(`inode=$(awk '$2 ~ /:239F$/ && $4=="0A" {print $10; exit}' $(ls /proc/net/tcp /proc/net/tcp6 2>/dev/null)); `+
  `for p in /proc/[0-9]*; do ls -l $p/fd 2>/dev/null | grep -q "socket:\\[$inode\\]" && { echo \${p#/proc/}; break; }; done; true`);
}
const ticks=Number(inEngine('getconf CLK_TCK'))||100;
// CPU seconds so far and resident memory in MiB of one process.
function sample(pid) {
 const [stat,status]=inEngine(`cat /proc/${pid}/stat; grep VmRSS /proc/${pid}/status`).split('\n').filter(Boolean);
 const fields=stat.slice(stat.lastIndexOf(')')+2).split(' ');
 return {cpu:(Number(fields[11])+Number(fields[12]))/ticks,rss:Number(status.match(/(\d+)/)[1])/1024};
}

async function round(pid,count) {
 const conversations=Array.from({length:count},()=>randomUUID());
 for(const conversation of conversations) {
  const opened=await openTurns(connection,{conversation,session:null});
  if(opened.state!=='open') throw new Error(`open: ${opened.state}`);
 }
 const before=sample(pid); const started=performance.now(); let most=before.rss;
 const sent=await Promise.all(conversations.map(conversation=>sendTurn({conversation,text:`CALL skills_list {}\nDELAY ${HOLD}\nREPLY done ${conversation.slice(0,8)}`})));
 if(sent.some(each=>each.state!=='started')) throw new Error(`send: ${sent.map(each=>each.state).join(', ')}`);
 const ended=()=>conversations.every(conversation=>turnEvents(conversation,0).some(event=>event.kind==='end'));
 while(!ended()) {
  most=Math.max(most,sample(pid).rss);
  if(performance.now()-started>(HOLD+120)*1000) throw new Error('the Turns did not end');
  await sleep(250);
 }
 const after=sample(pid); const seconds=(performance.now()-started)/1000;
 const outcomes=conversations.map(conversation=>turnEvents(conversation,0).find(event=>event.kind==='end').outcome);
 await sleep(10000);
 const idle=sample(pid);
 say(`${count} at once: ${seconds.toFixed(1)} s, every Turn ${[...new Set(outcomes)].join('/')}; CPU ${(100*(after.cpu-before.cpu)/seconds).toFixed(1)} % of one core over the round; memory ${before.rss.toFixed(0)} MiB before, ${most.toFixed(0)} MiB at most, ${idle.rss.toFixed(0)} MiB 10 s after`);
}

await main(async()=>{
 say(`engine ${engine.image}`);
 say(`host: ${cores()} cores; each Turn calls skills_list and its reply is held ${HOLD} s by the fake model`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const pid=dashboardPid();
 if(!pid) throw new Error('no process listens on 9119');
 say(`the dashboard process: ${inEngine(`tr '\\0' ' ' < /proc/${pid}/cmdline`).trim().slice(0,120)}`);
 const idle=sample(pid);
 say(`idle, before any Conversation: memory ${idle.rss.toFixed(0)} MiB`);
 for(const count of [1,4,8]) await round(pid,count);
 forgetTurns();
});
