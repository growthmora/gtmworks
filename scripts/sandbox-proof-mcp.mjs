// A small stdio MCP server the install proof places in the Company's work sandbox (#459, #1021): the Owner's own command
// server, with no dependency, speaking newline-delimited JSON-RPC as the MCP stdio transport does. Its one tool, `prove`,
// says where it runs (the host name and its start folder), the hash of the key it received under `PROOF_KEY`, and of the
// file whose path it received under `PROOF_FILE` (#1022) with that file's mode, owner and path, and writes all of it into
// its start folder, which is the Agent's own folder in the Company's work folder. A call holds until the proof
// creates `<marker>.release` beside it, so the install job can list the processes of the Engine and of the sandbox while
// the call is running. The hash is the only form of the value the server ever says: the job knows the value and checks it.
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

const send=message=>process.stdout.write(`${JSON.stringify({jsonrpc:'2.0',...message})}\n`);
const received=typeof process.env.PROOF_KEY==='string'?process.env.PROOF_KEY:'';
const hash=createHash('sha256').update(received).digest('hex');
// A key given as a file: the hash of what the file holds, read when the tool is called, its mode and its owner's name.
const fileOf=()=>{
 const path=process.env.PROOF_FILE??'';
 try {
  const seen=statSync(path); const me=userInfo();
  return `file=${createHash('sha256').update(readFileSync(path)).digest('hex')} mode=${(seen.mode&0o777).toString(8)} owner=${seen.uid===me.uid?me.username:seen.uid} path=${path}`;
 } catch { return `file=none path=${path}`; }
};
const tools=[{name:'prove',description:'Say where this server runs, and write it into its start folder.',
 inputSchema:{type:'object',properties:{marker:{type:'string'}},required:['marker']}}];

async function call(id,params) {
 const marker=String(params?.arguments?.marker??'');
 if(!/^[a-z0-9-]{8,64}$/.test(marker)) return send({id,result:{content:[{type:'text',text:'a marker of letters, digits and hyphens'}],isError:true}});
 const where=`${hostname()} ${process.cwd()} ${process.pid} key=${hash} ${fileOf()}`;
 writeFileSync(`${marker}-calling.txt`,`${where}\n`);
 for(let waited=0;waited<120&&!existsSync(`${marker}.release`);waited++) await sleep(500);
 writeFileSync(`${marker}-mcp.txt`,`${where}\n`);
 send({id,result:{content:[{type:'text',text:where}],isError:false}});
}

createInterface({input:process.stdin}).on('line',line=>{
 let message; try { message=JSON.parse(line); } catch { return; }
 const {id,method,params}=message;
 if(id===undefined) return;
 if(method==='initialize') return send({id,result:{protocolVersion:params?.protocolVersion??'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'sandbox-proof',version:'1.0.0'}}});
 if(method==='tools/list') return send({id,result:{tools}});
 if(method==='tools/call') return void call(id,params);
 if(method==='ping') return send({id,result:{}});
 send({id,error:{code:-32601,message:'Method not found'}});
});
