import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';

// `gtmworks install-owner --email <address>` (#2685, vault gtmworks decision 0179): the person who holds the server hands
// the install's ownership (Update now, Backup, each Company's Engine dashboard) to another Administrator. It refuses an
// email no Person has and a Person who is no Administrator of a Company here, and says who owns the install either way.
const fakeDocker=`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
printf 'The install owner is admin@example.com.\\n'
`;
function install(t) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-install-owner-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh'));
 writeFileSync(join(directory,'.env.install'),'');
 writeFileSync(join(directory,'bin/docker'),fakeDocker,{mode:0o755});
 const commands=join(directory,'commands');
 const run=(...args)=>spawnSync('sh',['scripts/install.sh',...args],{cwd:directory,env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands},encoding:'utf8'});
 const lines=()=>{ try { return readFileSync(commands,'utf8').trimEnd().split('\n').filter(Boolean); } catch { return []; } };
 return {directory,run,lines};
}

test('install-owner asks the web container to hand the install to the named Administrator', t => {
 const installDir=install(t);
 const result=installDir.run('install-owner','--email','admin@example.com');
 assert.equal(result.status,0,result.stderr);
 assert.deepEqual(installDir.lines(),['compose --env-file .env.install -f docker-compose.install.yml exec -T web node scripts/install-owner.mjs --email admin@example.com']);
 assert.equal(result.stdout,'The install owner is admin@example.com.\n');
});

test('install-owner needs an email, and refuses while a restore runs', async t => {
 const installDir=install(t);
 for(const args of [[],['--email'],['--other','x']]) {
  const refused=installDir.run('install-owner',...args);
  assert.notEqual(refused.status,0,args.join(' '));
  assert.match(refused.stderr,/Usage: gtmworks install-owner --email <email>/,args.join(' '));
 }
 assert.deepEqual(installDir.lines(),[],'a refused usage asked Docker for nothing');
 const holder=spawn('sh',['-c','exec 8>>.install-restore; flock -n 8 || exit 1; echo held; exec sleep 60'],{cwd:installDir.directory});
 t.after(()=>{ holder.kill('SIGKILL'); holder.stdout.destroy(); holder.unref(); });
 await new Promise(resolve=>holder.stdout.once('data',resolve));
 const refused=installDir.run('install-owner','--email','admin@example.com');
 assert.equal(refused.status,1,refused.stderr);
 assert.match(refused.stderr,/^A restore is running: wait for it to finish, then run this again\.$/m);
 assert.deepEqual(installDir.lines(),[],'the refused handover asked Docker for nothing');
});

const p1='00000000-0000-4000-8000-000000000001', p2='00000000-0000-4000-8000-000000000002';
// The Supabase server the script talks to: the Auth users, the people row, the two server functions. Every request is kept.
function supabase(t,{users=[{id:p2,email:'admin@example.com'},{id:p1,email:'owner@example.com'}],person={id:p2},owner=p1,rpcStatus=200,rpcBody=JSON.stringify(p2),ownerReadStatus=200}={}) {
 const requests=[];
 let current=owner;
 const server=createServer((request,response)=>{
  let body='';
  request.on('data',chunk=>{ body+=chunk; });
  request.on('end',()=>{
   const url=String(request.url);
   requests.push({method:request.method,url,body});
   response.setHeader('Content-Type','application/json');
   const one=url.match(/^\/auth\/v1\/admin\/users\/([^/?]+)/);
   if(one) return response.end(JSON.stringify(users.find(user=>user.id===one[1])||{}));
   if(url.startsWith('/auth/v1/admin/users')) return response.end(JSON.stringify({users}));
   if(url.startsWith('/rest/v1/people')) return response.end(JSON.stringify(person));
   if(url.startsWith('/rest/v1/rpc/install_owner_person')) {
    if(ownerReadStatus!==200) { response.writeHead(ownerReadStatus); return response.end('{"code":"57014","message":"canceling statement due to statement timeout"}'); }
    return response.end(JSON.stringify(current));
   }
   if(url.startsWith('/rest/v1/rpc/set_install_owner')) {
    if(rpcStatus===200) current=JSON.parse(body).person;
    response.writeHead(rpcStatus); return response.end(rpcBody);
   }
   response.writeHead(404); response.end('{}');
  });
 });
 return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>{
  t.after(()=>new Promise(done=>{ server.closeAllConnections(); server.close(done); }));
  resolve({url:`http://127.0.0.1:${server.address().port}`,requests});
 }));
}
function command(server,args) {
 return new Promise(resolve=>{
  const child=spawn(process.execPath,['scripts/install-owner.mjs',...args],
   {env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:server.url,SUPABASE_SERVICE_ROLE_KEY:'service-role'}});
  let stdout='',stderr='';
  child.stdout.on('data',chunk=>{ stdout+=chunk; });
  child.stderr.on('data',chunk=>{ stderr+=chunk; });
  child.on('close',status=>resolve({status,stdout,stderr}));
 });
}

test('the command hands the install to the Administrator and says who owns it now', async t => {
 const server=await supabase(t);
 const answer=await command(server,['--email','ADMIN@example.com']);
 assert.equal(answer.status,0,answer.stderr);
 assert.equal(answer.stdout,'The install owner is admin@example.com. Update now, Backup and each Company\'s Engine dashboard are theirs.\n');
 assert.equal(answer.stderr,'');
 const call=server.requests.find(request=>request.url.startsWith('/rest/v1/rpc/set_install_owner'));
 assert.deepEqual(JSON.parse(call.body),{person:p2});
});

// #2992: the write names whom it made the owner, so a read of the owner that fails after it never reports a done handover
// as not done.
test('a handover whose owner cannot be read back afterwards is still reported as done', async t => {
 const server=await supabase(t,{ownerReadStatus:500});
 const answer=await command(server,['--email','admin@example.com']);
 assert.equal(answer.status,0,answer.stderr);
 assert.equal(answer.stdout,'The install owner is admin@example.com. Update now, Backup and each Company\'s Engine dashboard are theirs.\n');
 assert.equal(answer.stderr,'');
 assert.equal(server.requests.filter(request=>request.url.startsWith('/rest/v1/rpc/set_install_owner')).length,1);
});

test('the command refuses an unknown email and a Person who is no Administrator, and names the owner it keeps', async t => {
 const nobody=await supabase(t,{users:[{id:p1,email:'owner@example.com'}]});
 const unknown=await command(nobody,['--email','nobody@example.com']);
 assert.notEqual(unknown.status,0);
 assert.equal(unknown.stderr,'No Person on this install has the email nobody@example.com. Nothing was changed. The install owner is owner@example.com.\n');
 assert.equal(unknown.stdout,'');
 assert.equal(nobody.requests.some(request=>request.url.startsWith('/rest/v1/rpc/set_install_owner')),false,'an unknown email changes nothing');
 const member=await supabase(t,{rpcStatus:403,rpcBody:'{"code":"42501","message":"installOwnerNotAdministrator","details":null,"hint":null}'});
 const refused=await command(member,['--email','admin@example.com']);
 assert.notEqual(refused.status,0);
 assert.equal(refused.stderr,'admin@example.com is not an Administrator of a Company on this install. Nothing was changed. The install owner is owner@example.com.\n');
 assert.equal(refused.stdout,'');
 const empty=await supabase(t);
 const usage=await command(empty,[]);
 assert.notEqual(usage.status,0);
 assert.match(usage.stderr,/^Usage: install-owner\.mjs --email <email>/);
 assert.deepEqual(empty.requests,[],'no email asks the database nothing');
});

test('the runtime image carries the command, and the threat model names it as a service-role holder', () => {
 assert.match(readFileSync('Dockerfile','utf8'),/ \/app\/scripts\/install-owner\.mjs \.\/scripts\/$/m);
 const doc=readFileSync('docs/threat-model.md','utf8');
 assert.ok(doc.includes('`scripts/install-owner.mjs`'));
 assert.ok(doc.includes('`set_install_owner`'));
 assert.match(readFileSync('scripts/install-owner.mjs','utf8'),/from '\.\.\/lib\/person-email\.mjs'/);
});

test('Settings › Your account\'s refusal names the command, in English and in Egyptian Arabic (#3420)', () => {
 for(const language of ['en','ar']) {
  const words=JSON.parse(readFileSync(`lib/messages/areas/settings-account.${language}.json`,'utf8'));
  assert.match(words.accountDeleteInstallOwner,/gtmworks install-owner --email /,language);
 }
});
