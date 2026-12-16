// One attempt at a Plan board comment, replayed through a fresh Add-on store on a database (#3522): a process that never
// saw the first attempt, as the Add-on is after a restart, with nothing of it in memory. It runs the store's own write
// path (addons/plan-board/db.mjs `addComment`, `commentOnce`) with the Add-on's own role and no server, socket, mail or
// worker loop, so it starts no second owner of anything; it is the replayable fixture tests/plan-board-comment-retry.spec.ts
// uses after its fresh read, and the install's pair proof may use the same way on its disposable install.
//
//   echo '{"by":{"company":"…","person":"…","role":"manager"},"card":"…","body":{"body":"…","request":"<uuid>"}}' \
//     | node scripts/comment-retry-replay.mjs postgresql://plan_board:…@host:port/postgres
//
// It prints one line of JSON: `{"status":201,"answer":{…}}` for a comment written or answered again, or
// `{"status":<4xx>,"error":"<reason>"}` for a refusal. Any other failure exits 1 with its message.
import { boardStore } from '../addons/plan-board/db.mjs';
import { Refused } from '../addons/plan-board/refused.mjs';

const url=process.argv[2]??'';
if(!/^postgres(ql)?:\/\//.test(url)) { console.error('usage: node scripts/comment-retry-replay.mjs <the Add-on role\'s database URL> < attempt.json'); process.exit(1); }
let input='';
for await(const chunk of process.stdin) input+=chunk;
const {by,card,body}=JSON.parse(input);
const store=boardStore(url);
try {
 const answer=await store.addComment(by,card,body);
 console.log(JSON.stringify({status:201,answer}));
} catch(error) {
 if(!(error instanceof Refused)) { console.error(/** @type {Error} */(error).message); process.exitCode=1; }
 else console.log(JSON.stringify({status:error.status,error:error.reason}));
} finally { await store.end(); }
