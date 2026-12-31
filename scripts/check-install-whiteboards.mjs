// CI runs this on stdin inside /app in the installed web container (scripts/ci-install-lib.sh engine_node), in the proxy
// area, once the first Company's Engine is pointed at the fake model (point_engine_at_fake_model). It proves #5051 on the
// pinned Engine with gtmworks's plugin as the install mounts it: the Administrator asks the main Agent for a whiteboard in a
// private Conversation, and the Agent, scripted by the fake model served here, uses each of its four tools over the Engine's
// own network: the board is the Administrator's, private and three levels deep; a change with one key happens once; an image
// its terminal made in the work folder goes on the board, and comes back as a file its terminal reads the same. It prints
// names and states only, never a key.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const app='http://localhost:3000';
const engineManagement=process.env.HERMES_MANAGEMENT_ADDRESS||'http://gtmworks-engine-first:9119';
const {companyProfile}=await import(`${process.cwd()}/lib/agent-toolsets.mjs`);
const until=async(what,read,seconds)=>{
 for(let left=seconds;left>0;left--) { const found=await read(); if(found) return found; await new Promise(resolve=>setTimeout(resolve,1000)); }
 throw new Error(`${what} within ${seconds}s`);
};

// The fake model: a message that holds "PROOF <id>" is answered by that proof's calls, one a turn of the model, the plugin's
// tools through the Engine's tool search bridge, then by "done". What each call answered is kept for the proof to read.
const proofs=new Map(), asks=[];
const textOf=message=>{ const said=message?.content; return typeof said==='string'?said:Array.isArray(said)?said.map(part=>typeof part?.text==='string'?part.text:'').join(''):''; };
const server=createServer((request,response)=>{
 let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>{
  if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
  const body=JSON.parse(raw||'{}'), turn=[...(body.messages??[])].reverse(), userAt=turn.findIndex(message=>message?.role==='user');
  // A side request of the Engine's, such as the chat's title, offers no tools.
  const proof=body.tools?.length?proofs.get(/PROOF ([0-9a-f-]{36})/.exec(textOf(turn[userAt]))?.[1]):undefined;
  const answers=userAt<0?[]:turn.slice(0,userAt).filter(message=>message?.role==='tool').reverse().map(textOf);
  asks.push(`${proof?'proof':'other'}, ${answers.length} tool answers`);
  if(proof) { proof.answers=answers; proof.done=answers.length>=proof.calls.length; }
  const next=proof?.calls[answers.length];
  const call=next&&{id:`call_${answers.length}_${randomUUID().slice(0,8)}`,type:'function',function:next.name.startsWith('whiteboard_')?{name:'tool_call',arguments:JSON.stringify(next)}:{name:next.name,arguments:JSON.stringify(next.arguments)}};
  const finish=call?'tool_calls':'stop', usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
  if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:call?{role:'assistant',content:null,tool_calls:[call]}:{role:'assistant',content:'done'},finish_reason:finish}],usage})); }
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
  chunk([{index:0,delta:call?{role:'assistant',tool_calls:[{index:0,...call}]}:{role:'assistant',content:'done'},finish_reason:null}]);
  chunk([{index:0,delta:{},finish_reason:finish}]);
  chunk([],{usage});
  response.end('data: [DONE]\n\n');
 });
});
await new Promise(resolve=>server.listen(8080,'0.0.0.0',resolve));
try {
 const signed=await fetch('http://gateway:8080/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:anon,'content-type':'application/json'},
  body:JSON.stringify({email:'proxy-owner@example.com',password:'proxy-owner-password'})}).then(answer=>answer.json());
 assert.ok(signed.access_token,'the Administrator signs in');
 const cookie=`sb-gtmworks-auth-token=base64-${Buffer.from(JSON.stringify(signed)).toString('base64url')}`;
 const rows=path=>fetch(`http://gateway:8080/rest/v1/${path}`,{headers:{apikey:anon,Authorization:`Bearer ${signed.access_token}`}}).then(answer=>answer.json());
 const [first]=await rows('companies?select=id&name=eq.Proxy%20Company'); assert.ok(first,'the first Company is there'); const company=first.id;
 const [lead]=await rows(`hermes_agents?select=id&is_default=eq.true&company_id=eq.${company}`); assert.ok(lead,'it has a main Agent');
 const profile=companyProfile(company);
 const pointed=await fetch(`${engineManagement}/api/config?profile=${profile}`,{method:'PUT',headers:{Authorization:`Bearer ${process.env.ENGINE_KEY}`,'Content-Type':'application/json'},
  body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://web:8080/v1',api_key:'fake-model-key',context_length:128000}}})});
 assert.equal(pointed.status,200,'the main Agent\'s profile points at the fake model');
 const send=async(method,path,body)=>{
  const answer=await fetch(`${app}${path}`,{method,headers:{cookie,origin:app,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:answer.status,body:await answer.json().catch(()=>null)};
 };
 // One message in a new private Conversation, and what each of its calls answered.
 const asked=async(words,calls)=>{
  const id=randomUUID(), proof={calls,answers:[],done:false}; proofs.set(id,proof);
  const message={company,conversation:randomUUID(),sendKey:randomUUID(),message:`${words}\nPROOF ${id}`,agent:lead.id};
  let last; await until('the message is taken',async()=>{ last=await send('POST','/api/conversations',message); return last.status<300; },120).catch(error=>{ throw new Error(`${error.message} (HTTP ${last?.status} ${last?.body?.error??''})`); });
  await until('the Agent has used its tools',()=>proof.done,240).catch(error=>{ throw new Error(`${error.message}; the fake model was asked ${JSON.stringify(asks.slice(-8))}; the tools answered ${JSON.stringify(proof.answers).slice(0,2000)}`); });
  return proof.answers.map(text=>{ try { return JSON.parse(text); } catch { return text; } });
 };
 const tool=(name,args={})=>({name,arguments:args});

 const [made]=await asked('Draw me a strategy for a coffee shop',[tool('whiteboard_make',{title:'Coffee shop',outline:'- Menu\n  - Coffee\n    - Beans\n  - Bakery\n- Marketing\n  - Opening the shop'})]);
 assert.equal(made.success,true,`whiteboard_make: ${JSON.stringify(made).slice(0,500)}`);
 const read=async()=>{ const got=await send('GET',`/api/whiteboards/${made.whiteboard}?company=${company}`); assert.equal(got.status,200,'the Administrator reads the board'); return got.body; };
 const drawn=await read(), of=new Map(drawn.items.map(one=>[one.id,one])), deep=one=>one.parent?1+deep(of.get(one.parent)):0;
 assert.deepEqual([drawn.board.mine,drawn.board.shared,Math.max(...drawn.items.map(deep))],[true,false,3],'the board is theirs, private, and three levels deep');

 const png='iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
 const file=`/work/${profile}/whiteboard-proof.png`, acts=[{do:'add',to:'root',title:'Money'},{do:'add',kind:'image',file},{do:'delete',id:'ffffffff'}], change=tool('whiteboard_change',{board:made.whiteboard,acts,key:`proof-${randomUUID().slice(0,8)}`});
 const [,listed,changed,again]=await asked('Put the logo on it',[tool('terminal',{command:`mkdir -p /work/${profile} && echo ${png} | base64 -d > ${file}`}),tool('whiteboard_list'),change,change]);
 assert.ok(JSON.stringify(listed).includes(made.whiteboard),`whiteboard_list names it: ${JSON.stringify(listed).slice(0,500)}`);
 assert.deepEqual([changed.success,(changed.refused??[]).map(one=>[one.ask,one.reason])],[true,[[3,'gone']]],`whiteboard_change: ${JSON.stringify(changed).slice(0,900)}`);
 assert.equal(again.repeated,true,'the same change with the same key happens once');
 const now=await read(), image=now.items.find(one=>one.kind==='image'); assert.ok(image,'the image is on the board'); assert.equal(now.items.filter(one=>one.data.title==='Money').length,1);
 const digest=createHash('sha256').update(Buffer.from(png,'base64')).digest('hex'), kept=`/work/${profile}/whiteboard-${digest.slice(0,16)}.png`;
 const [outline,seen,summed]=await asked('What is on it?',[tool('whiteboard_read',{board:made.whiteboard}),tool('whiteboard_read',{board:made.whiteboard,id:image.id}),tool('terminal',{command:`sha256sum ${kept}`})]);
 assert.match(outline.outline??'',/- Coffee \[\w+\]\n +- Beans \[\w+\]/,`whiteboard_read: ${JSON.stringify(outline).slice(0,500)}`);
 assert.equal(seen.file,kept,`an image of the board is a file of the work folder: ${JSON.stringify(seen).slice(0,500)}`);
 assert.ok(JSON.stringify(summed).includes(digest),`its terminal reads the same image: ${JSON.stringify(summed).slice(0,300)}`);
 console.log(`Whiteboards: the main Agent made, listed, changed and read the Administrator's board ${made.whiteboard} through its four tools, an image there and back`);
} finally { server.close(); }
