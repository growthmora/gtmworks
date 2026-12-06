import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHermes } from './fake-hermes.mjs';
import { engineSocket, forgetListeners } from '../lib/engine/transport.mjs';

// The Hermes wire fake answers a reaction on a message as docs/engine-probes/message-reactions.md recorded the pinned
// Engine answering it (#1492). The case drives the fake as the probe drove the Engine, through gtmworks's own transport,
// prints each answer as the probe's line and compares it with the line the probe printed.

const PROFILE='chat';
const KEY='test-only-key';
const record=readFileSync('docs/engine-probes/message-reactions.md','utf8').split('# 6. The run')[1];
const recorded=(id,label)=>{
 const start=`${id} ${label}: `;
 const found=record.split('\n').find(line=>line.startsWith(start));
 assert.ok(found,`the probe recorded no line "${start}"`);
 return found.slice(start.length);
};
const line=(id,label,value)=>assert.equal(value,recorded(id,label),`line ${id} ${label}`);
const listed=reactions=>JSON.stringify((reactions??[]).map(({emoji,author,seen})=>({emoji,author,...(seen!==undefined?{seen}:{})})));

let fake; let connection;
before(async()=>{
 fake=await fakeHermes();
 fake.settings.profiles.set(PROFILE,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 connection={address:fake.address,managementAddress:fake.managementAddress,key:KEY};
});
after(()=>fake.close());
beforeEach(()=>forgetListeners());

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:KEY}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise(resolve=>{
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={})=>new Promise((resolve,reject)=>{
  const at=++id;
  const late=setTimeout(()=>{ waiting.delete(at); reject(new Error(`${method}: no answer`)); },5000);
  waiting.set(at,frame=>{ clearTimeout(late); resolve(frame); });
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const must=async(method,params)=>{ const got=await call(method,params); assert.equal(got.error,undefined,`${method}: ${JSON.stringify(got.error)}`); return got.result; };
 return {events,call,must,ready:ready.then(()=>must('client.capabilities',{server_requests:true})),
  close:()=>new Promise(resolve=>{ ws.addEventListener('close',()=>resolve(),{once:true}); ws.close(); })};
}
// Polled, never a fixed wait.
async function until(check,what) {
 const ends=Date.now()+5000;
 for(;;) { const got=check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}
const storedMessages=async session=>(await (await fetch(`${fake.managementAddress}/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=100`,{headers:{authorization:`Bearer ${KEY}`}})).json()).messages;

test('1 and 2. a reaction is kept on the message\'s row of the session, and read back, as the pinned Engine did', async()=>{
 const socket=openSocket(); await socket.ready;
 const made=await socket.must('session.create',{profile:PROFILE});
 const sent=await socket.must('prompt.submit',{session_id:made.session_id,text:'Write three subject lines.\nREPLY Here are the three subject lines.'});
 await until(()=>socket.events.some(event=>event.session_id===made.session_id&&event.type==='message.complete'),'the turn ends');
 const rows=await storedMessages(made.stored_session_id);
 const person=rows.find(row=>row.role==='user'); const reply=rows.findLast(row=>row.role==='assistant');
 line('1.1','the stored messages route gives each row the Engine\'s own row id (`id`), the person\'s the one prompt.submit answered',
  `${typeof person.id==='number'&&typeof reply.id==='number'?'yes':'no'}, ${person.id===sent.user_row_id?'the same':'another'}`);
 const good=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'👍'});
 line('1.2','message.react {session_id, row_id: the reply\'s, emoji: 👍} answers',`row_id the reply's: ${good.row_id===reply.id}; reactions ${listed(good.reactions)}`);
 const replaced=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'❤️'});
 line('1.3','another emoji from the same person',`reactions ${listed(replaced.reactions)}`);
 const same=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'❤️'});
 line('1.4','the same emoji again',`reactions ${listed(same.reactions)}`);
 await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'💡'});
 const cleared=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:null});
 line('1.5','emoji: null after 💡',`reactions ${listed(cleared.reactions)}`);
 const agentOn=await socket.must('message.react',{session_id:made.session_id,row_id:person.id,emoji:'👍',author:'agent'});
 line('1.6','message.react {row_id: the person\'s, emoji: 👍, author: agent} answers',`reactions ${listed(agentOn.reactions)}`);
 await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'✅'});
 const other=await socket.call('message.react',{session_id:made.session_id,row_id:999999,emoji:'👍'});
 line('1.7','a row that is not the session\'s',other.error?`error ${other.error.code} ${other.error.message}`:`answers ${JSON.stringify(other.result)}`);
 const bad=await socket.call('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'  '});
 line('1.8','an empty emoji',bad.error?`error ${bad.error.code} ${bad.error.message}`:'answers');
 await socket.close();
 const again=await storedMessages(made.stored_session_id);
 line('2.1','the stored messages route, after the socket closed, gives the reply\'s display_metadata.reactions',listed(again.find(row=>row.id===reply.id)?.display_metadata?.reactions));
 line('2.2','and the person\'s message\'s',listed(again.find(row=>row.id===person.id)?.display_metadata?.reactions));
});
