// The test sites of the vault probe (run.sh): one server on the sandbox's own network under three names. `/` is a sign-in
// page, `/code` asks for a one-time code, and `/kept` says what the page was last sent, as only its own server can tell.
import {createServer} from 'node:http';
const kept=new Map();
const page=(title,body)=>`<!doctype html><meta charset="utf-8"><title>${title}</title><body><h1>${title}</h1>${body}`;
// The sandbox reaches the web by the Company's exit, a proxy named `exit`: this server is that too, for its own names.
const server=()=>createServer((request,response)=>{
 const host=String(request.headers.host).split(':')[0], url=new URL(request.url,'http://site');
 let raw=''; request.on('data',part=>{ raw+=part; }); request.on('end',()=>{
  if(request.method==='POST') { kept.set(host,Object.fromEntries(new URLSearchParams(raw))); response.writeHead(303,{Location:'/code'}); return response.end(); }
  if(url.pathname==='/kept') { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify(kept.get(host)??null)); }
  response.writeHead(200,{'Content-Type':'text/html'});
  response.end(url.pathname==='/code'
   ?page(`Code for ${host}`,'<form method="post" action="/"><label>Code <input name="otp" autocomplete="one-time-code" inputmode="numeric"></label><button>Go on</button></form>')
   :page(`Sign in to ${host}`,'<form method="post" action="/"><label>Email <input name="email" type="email" autocomplete="username"></label><label>Password <input name="password" type="password" autocomplete="current-password"></label><button>Sign in</button></form>'));
 });
});
for(const port of [80,3128]) server().listen(port);
