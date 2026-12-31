import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as ask } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { packFiles } from '../scripts/pack-files.mjs';
import { packedFiles } from '../scripts/web-requests.mjs';

// #4510: the build packs its scripts and stylesheets once, and the web server sends those bytes to a browser that takes
// them instead of packing each file again for every browser. Everything else is Next's to answer, as before.
const script='export const words="a script the browser runs ";\n'.repeat(200), style='.card{color:red}\n'.repeat(200);
async function served(work) {
 const dir=mkdtempSync(join(tmpdir(),'gtmworks-packed-4510-')); const folder=join(dir,'.next/static');
 mkdirSync(join(folder,'chunks'),{recursive:true}); mkdirSync(join(folder,'media'),{recursive:true});
 writeFileSync(join(folder,'chunks/0a~b.js'),script); writeFileSync(join(folder,'chunks/1c.css'),style); writeFileSync(join(folder,'chunks/tiny.js'),'1'); writeFileSync(join(folder,'media/inter.woff2'),script);
 writeFileSync(join(dir,'secret.js.br'),'secret');
 const size=await packFiles(dir);
 const server=createServer(packedFiles(dir,(_,response)=>{ response.setHeader('x-by','next'); response.end('next'); }));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 // Asked by the path as it is written, which `fetch` would tidy first.
 const get=(path,{method='GET',...headers}={})=>new Promise((resolve,reject)=>{ const one=ask({host:'127.0.0.1',port:server.address().port,path,method,headers},response=>{ const parts=[]; response.on('data',part=>parts.push(part)).on('end',()=>resolve({status:response.statusCode,headers:response.headers,body:Buffer.concat(parts)})); }); one.on('error',reject).end(); });
 try { await work({dir,folder,get,size}); } finally { server.close(); rmSync(dir,{recursive:true,force:true}); }
}

test('a build\'s scripts and stylesheets are packed, and nothing that packing does not help',()=>served(async({folder,size})=>{
 for(const [name,text] of [['chunks/0a~b.js',script],['chunks/1c.css',style]]) assert.equal(brotliDecompressSync(readFileSync(join(folder,`${name}.br`))).toString(),text);
 assert.equal(existsSync(join(folder,'chunks/tiny.js.br')),false); assert.equal(existsSync(join(folder,'media/inter.woff2.br')),false);
 assert.equal(size.from,script.length+style.length); assert.ok(size.to<size.from/10);
}));

test('a browser that takes Brotli is sent the packed file, kept for good, whatever release its address names',()=>served(async({folder,get})=>{
 for(const [name,type,text] of [['chunks/0a~b.js','application/javascript; charset=UTF-8',script],['chunks/1c.css','text/css; charset=UTF-8',style]]) for(const query of ['','?dpl=abc']) {
  const answer=await get(`/_next/static/${name}${query}`,{'accept-encoding':'gzip, deflate, br, zstd'});
  assert.equal(answer.status,200); assert.equal(answer.headers['content-type'],type); assert.equal(answer.headers['content-encoding'],'br'); assert.equal(answer.headers.vary,'Accept-Encoding');
  assert.equal(answer.headers['cache-control'],'public, max-age=31536000, immutable');
  assert.equal(Number(answer.headers['content-length']),readFileSync(join(folder,`${name}.br`)).length); assert.equal(brotliDecompressSync(answer.body).toString(),text);
 }
 const head=await get('/_next/static/chunks/1c.css',{method:'HEAD','accept-encoding':'br'}); assert.equal(head.headers['content-encoding'],'br'); assert.equal(head.body.length,0);
}));

test('everything else is Next\'s: a browser without Brotli, a part of a file, a file not packed or gone, a write, another path',()=>served(async({folder,get})=>{
 const br={'accept-encoding':'br'}, file='/_next/static/chunks/0a~b.js';
 const next=async(path,how)=>assert.equal((await get(path,how)).headers['x-by'],'next',`${path} ${JSON.stringify(how)}`);
 for(const accepted of ['gzip','identity','br;q=0','br; q=0.0','bracket']) await next(file,{'accept-encoding':accepted});
 await next(file,{}); await next(file,{...br,range:'bytes=0-9'}); await next(file,{...br,method:'POST'});
 for(const path of ['/_next/static/chunks/tiny.js','/_next/static/media/inter.woff2','/_next/static/../../secret.js','/_next/static/chunks/0a~b.js.br','/chunks/0a~b.js','/','//']) await next(path,br);
 assert.equal((await get(file,{'accept-encoding':'gzip, br;q=0.8'})).headers['content-encoding'],'br');
 rmSync(join(folder,'chunks/0a~b.js.br')); await next(file,br);
}));

test('the build packs what it made, and the web server sends it before Next',()=>{
 assert.match(readFileSync('scripts/build.sh','utf8'),/next build\n(?:#.*\n)*npx --no-install vite build --config device\/vite\.config\.mts[^\n]*\n(?:#.*\n)*exec node scripts\/pack-files\.mjs\n$/);
 assert.match(readFileSync('scripts/web-server.mjs','utf8'),/packedFiles\(dir, app\.getRequestHandler\(\)\)/);
});
