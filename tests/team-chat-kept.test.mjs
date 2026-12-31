import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptAgain, keptByServer } from '../lib/team-chat-kept.mjs';

// #4455: the name of who stopped a Team chat's Turn, or answered its prompt, is tried three times; one that could not be kept is
// said in the server's log with the database's own code, since the page then draws the Engine's line with no name beside it.
keptAgain.ms=1;
const asked=async(answers,args=()=>({generation:3}))=>{
 const calls=[]; const said=[]; const error=console.error; console.error=line=>said.push(String(line));
 try { await keptByServer({rpc:async(name,args)=>{ calls.push([name,args]); return {error:answers[calls.length-1]??null}; }},'write_team_chat_stop',args); } finally { console.error=error; }
 return {calls,said};
};

test('a name kept on a later try is written once more and says nothing',async()=>{
 const {calls,said}=await asked([{code:'40001'}]);
 assert.deepEqual(calls,[['write_team_chat_stop',{generation:3}],['write_team_chat_stop',{generation:3}]]);
 assert.deepEqual(said,[]);
});

test('a name refused three times is given up, and the log names the write and the refusal',async()=>{
 const {calls,said}=await asked([{code:'42501'},{code:'42501'},{code:'42501'}]);
 assert.equal(calls.length,3);
 assert.equal(said.length,1);
 assert.match(said[0],/write_team_chat_stop not recorded: 42501/);
});

test('each try asks for what it writes afresh, so a length of time counts the tries before it (#5828)',async()=>{
 let ago=60;
 const {calls}=await asked([{code:'57014'}],()=>({ago:ago++}));
 assert.deepEqual(calls.map(([,args])=>args),[{ago:60},{ago:61}]);
});
