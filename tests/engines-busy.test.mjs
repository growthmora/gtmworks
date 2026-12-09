import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

// The updater's question before an automatic update (#2119): every Engine's own GET /health/detailed, and only an Engine
// it names as working holds the update. An Engine that does not answer is not busy. Each stand-in takes the port the OS
// hands it (#2150), and the script is told that port as the line's third field.
test('engines-busy names an Engine whose Agent is working, and passes over one that is idle or does not answer', async t => {
 const seen=[];
 const answer=(body,address)=>new Promise(resolve=>{
  const server=createServer((request,response)=>{
   seen.push({address,authorization:request.headers.authorization,path:request.url});
   response.writeHead(200,{'Content-Type':'application/json'});
   response.end(JSON.stringify(body));
  });
  t.after(()=>server.close());
  server.listen(0,address,()=>resolve(server));
 });
 const busy=await answer({gateway_busy:true,active_agents:2},'127.0.0.1');
 const idle=await answer({gateway_busy:false,active_agents:0},'127.0.0.2');
 const run=spawn(process.execPath,[resolve('scripts/engines-busy.mjs')],{stdio:['pipe','pipe','pipe']});
 let out=''; run.stdout.on('data',chunk=>{ out+=chunk; });
 run.stdin.end(`127.0.0.1\tbusy-key\t${busy.address().port}\n127.0.0.2\tidle-key\t${idle.address().port}\nno-such-engine.test\tdead-key\t${busy.address().port}\n`);
 const status=await new Promise(resolve=>run.on('exit',resolve));
 assert.equal(status,0);
 assert.equal(out,'Engine 127.0.0.1: 2 Agents working\n');
 // The key reaches the Engine as its Bearer token, and no key is printed.
 assert.ok(seen.some(one=>one.address==='127.0.0.1'&&one.authorization==='Bearer busy-key'&&one.path==='/health/detailed'));
 assert.ok(seen.some(one=>one.address==='127.0.0.2'&&one.authorization==='Bearer idle-key'));
 assert.ok(!out.includes('busy-key')&&!out.includes('idle-key')&&!out.includes('dead-key'));
});
