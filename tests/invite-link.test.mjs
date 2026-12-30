import { typedFragment } from '../lib/first-run-answer.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { attemptSecret, generateLinkSecret, inviteLink, linkAlreadyMade, linkSecretHash, linkSecretShape } from '../lib/company-link.mjs';
import { generateOwnerSecret, ownerSecretHash } from '../lib/owner-link.mjs';
import { inviteLinkInput } from '../lib/first-run-input.mjs';
import { inviteRoleKeys } from '../lib/member-roles.mjs';
import { isUuid } from '../lib/uuid.mjs';

// The Invite link (#950, ADR 0019) is made the way the first-Owner link is (#383): a 256-bit secret after `#code=`, only
// its sha256 kept, and the page sends the secret in a form body, never in an address.
const action=readFileSync('app/invite-link-actions.ts','utf8');
const route=readFileSync('app/join/submit/route.ts','utf8');
const form=readFileSync('app/join/form.tsx','utf8');
const require=createRequire(import.meta.url);
function loadAction(imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync('app/invite-link-actions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process,console,JSON,Uint8Array,Number});
 return exports.makeInviteLink;
}

test('an Invite link secret has 256 bits and sits after # in the address, never before it', () => {
 const secret=generateLinkSecret();
 assert.match(secret,linkSecretShape);
 assert.notEqual(secret,generateLinkSecret());
 const link=inviteLink('https://app.example.test',secret);
 assert.equal(link,`https://app.example.test/join#code=${secret}`);
 assert.equal(link.slice(0,link.indexOf('#')).includes(secret),false,'nothing before # names the secret');
 assert.match(form,/setupCodeFromHash\(window\.location\.hash\)/);
 assert.match(form,/body\.set\('code',code\)/);
});

test('the first-Owner link and the Invite link share one secret and one hash', () => {
 assert.equal(generateOwnerSecret,generateLinkSecret);
 assert.equal(ownerSecretHash,linkSecretHash);
 const secret=generateLinkSecret();
 assert.equal(linkSecretHash(secret),createHash('sha256').update(secret).digest('hex'));
});

test('only the hash reaches the database: the action sends it with the Administrator\'s session, the route looks it up by it', () => {
 assert.match(action,/rpc\('make_invite_link',\{c:company,label,link_role:role,agents,link_hash:linkSecretHash\(secret\)\}\)/);
 assert.doesNotMatch(action,/link_hash:secret\b/);
 assert.match(route,/hash=linkSecretHash\(secret\)/);
 assert.match(route,/rpc\('invite_link_open',\{link_hash:hash\}\)/);
 // #3993: the page is told who invited the Person, the Role, the Agents and the name typed for them, only after the
 // server finds the link open; a closed link answers 410 before any of them is read. A Guest link's label is an email,
 // so it is never answered as a name (#4008).
 assert.match(route,/inviter:link\.inviter\?\?null,agents:Array\.isArray\(link\.agents\)\?link\.agents:\[\],label:link\.role==='guest'\?null:link\.label\?\?null/);
 assert.match(form,/defaultValue=\{typed\.name\|\|checked\.label\|\|''\}/);
 assert.match(route,/rpc\('claim_invite_link',\{link_hash:hash,person,person_name:input\.name,language:'en'\}\)/);
 assert.doesNotMatch(route,/link_hash:secret\b/);
});

test('a Person with an account signs in on the join page and the signed-in session sends the form (#952)', () => {
 // The page swaps to a sign-in form that keeps the link's secret in the body and marks itself, so the server reads the
 // Person from the session the browser just made instead of making an account. The password never goes in that form.
 assert.match(form,/signInWithPassword/);
 assert.match(form,/signedInForm\.current\?\.submit\(\)/);
 assert.match(form,/ref=\{signedInForm\}[\s\S]{0,300}name="mode" value="signin"/);
 assert.doesNotMatch(form,/ref=\{signedInForm\}[\s\S]{0,300}name="password"/);
 assert.match(route,/form\.get\('mode'\)==='signin'/);
 assert.match(route,/auth\.getUser\(\)/);
 assert.match(route,/rpc\('claim_invite_link',\{link_hash:hash,person:user\.id,person_name:null,language:'en'\}\)/);
 // An active Member is told so by the page's own check of the still-unused link (#775).
 assert.match(route,/alreadyMember/);
 assert.match(route,/\/join#code=\$\{secret\}/);
 assert.doesNotMatch(route,/already=1/);
 // A failed signed-in join comes back in sign-in mode, so its error sits under the sign-in form (#952).
 assert.match(route,/form\.get\('mode'\)==='signin'\?'&mode=signin':''/);
 assert.match(route,/again\('signIn'\)/);
 // The page asks whether the signed-in person is already a Member without spending the link.
 assert.match(route,/rpc\('invite_link_member',\{link_hash:hash,person:user\.id\}\)/);
 assert.match(form,/checked\.member/);
});

test('the join page asks for a name, email and password, and nothing about the Company or the Role', () => {
 const values={name:' Žofie ',email:' Nour@Example.com ',password:'long-enough-1',confirm:'long-enough-1'};
 const read=entries=>({get:name=>Object.hasOwn(entries,name)?entries[name]:null});
 assert.deepEqual(inviteLinkInput(read(values)),{name:'Žofie',email:'nour@example.com',password:'long-enough-1'});
 for(const change of [{name:''},{email:'bad'},{password:'short'},{confirm:'another-password'}])
  assert.equal(inviteLinkInput(read({...values,...change})),null,JSON.stringify(change));
 assert.deepEqual(inviteLinkInput(read({...values,role:'owner',company:'Other'})),{name:'Žofie',email:'nour@example.com',password:'long-enough-1'});
});

test('an email taken by an account an ended invitation left unused is taken over on the server, never deleted (#966)', () => {
 // Only after Auth refuses the email as taken does the server ask, by the email the form sent, whether its account is unused.
 assert.match(route,/exists\)[\s\S]{0,700}rpc\('invite_link_unused_account',\{account_email:input\.email\}\)/);
 assert.match(route,/updateUserById\(unused,\{password:input\.password,email_confirm:true\}\)/);
 // Any other account keeps its refusal.
 assert.match(route,/if\(typeof unused==='string'\)[\s\S]{0,200}updateUserById\(unused/);
 // An account the link was made for recovers through the server's own check; any other keeps its refusal (#3994).
 assert.match(route,/if\(recoverAsked \|\| typeof recover!=='string'\) return NextResponse\.redirect\(again\('emailTaken'\),303\)/);
 // A failed claim puts the taken-over account back without the password; only an account this request made is deleted.
 assert.match(route,/takenOver\s*\?\s*await admin\.rpc\('invite_link_release_account',\{person\}\)[^\n]*data!==true[^\n]*\n\s*:\s*await admin\.auth\.admin\.deleteUser\(person\)/);
 assert.equal(route.match(/deleteUser\(/g).length,1);
});

test('a refused join sends the typed name and email back after #, never the password (#3466)', () => {
 assert.match(route,/const again=[^\n]*#\$\{typedFragment\(secret,form\)\}`\)/);
 const sent=new FormData();
 for(const [field,value] of Object.entries({code:'other',name:'Žofie + Co',email:'nour+gtm@example.com',password:'long-enough-1',confirm:'long-enough-1'})) sent.set(field,value);
 assert.deepEqual(Object.fromEntries(new URLSearchParams(typedFragment('secret',sent))),{code:'secret',name:'Žofie + Co',email:'nour+gtm@example.com'});
 assert.match(form,/defaultValue=\{typed\.name/);
 assert.match(form,/defaultValue=\{typed\.email\}/);
});

// #3999: the action takes no email or note, and ignores them when a direct request passes them.
test('the Invite link action takes no email or note and ignores them when a request sends them', async () => {
 const calls=[]; let tableReads=0, authReads=0;
 const db={
  auth:{getUser:async()=>{ authReads++; return {data:{user:{id:'00000000-0000-4000-8000-000000000001'}}}; }},
  from:()=>{ tableReads++; throw new Error('the action must read no table for an email or note'); },
  rpc:async(name,args)=>{ calls.push([name,args]); return {data:null,error:null}; },
 };
 const makeInviteLink=loadAction({
  '@/lib/diagnostics.mjs':{withActionLog:(_name,run)=>run,logActionFailure:()=>{}},
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/route-permissions.mjs':{actionAllowed:async()=>true},
  '@/lib/app-origin.mjs':{appUrl:path=>new URL(path,'https://app.example.test')},
  '@/lib/company-link.mjs':{attemptSecret,inviteLink,linkAlreadyMade,linkSecretHash},
  '@/lib/member-roles.mjs':{inviteRoleKeys},
  '@/lib/uuid.mjs':{isUuid},
  '@/lib/invite-link-cancel':{cancelAnswer:()=>null},
 });
 const agent='00000000-0000-4000-8000-000000000010';
 const answer=await makeInviteLink('00000000-0000-4000-8000-000000000001','Nour Salah','viewer',[agent],{email:'delivered@resend.dev',note:'Welcome'});
 assert.deepEqual(Object.keys(answer),['link']);
 assert.match(answer.link,/^https:\/\/app\.example\.test\/join#code=[a-f0-9]{64}$/);
 assert.deepEqual(calls.map(([name])=>name),['make_invite_link']);
 assert.equal(calls[0][1].label,'Nour Salah');
 assert.equal(calls[0][1].link_role,'viewer');
 assert.deepEqual(calls[0][1].agents,[agent]);
 assert.equal(tableReads,0,'no company or person is read for an email or note');
 assert.equal(authReads,0,'no sender is read for an email or note');
 assert.doesNotMatch(readFileSync('app/invite-link-actions.ts','utf8'),/invite-mail|emailOf|noteOf|sendInvite|InviteExtra/);
});

// #3994: a former Member the link was made for recovers their own account through it; the database names the Person
// only for that Person's link, and the link is claimed before their password is set.
test('a former Member recovers their own account through the link made for them, claimed before the password is set (#3994)', () => {
 assert.match(route,/rpc\('invite_link_recoverable_account',\{link_hash:hash,account_email:input\.email\}\)/);
 const recoverClaim=route.indexOf("rpc('claim_invite_link',{link_hash:hash,person:recover");
 const recoverPassword=route.indexOf('updateUserById(recover,{password:input.password,email_confirm:true})');
 assert.ok(recoverClaim>0&&recoverClaim<recoverPassword,'claim the link, then set the recovered account\'s password');
 assert.doesNotMatch(route,/deleteUser\(recover/);
 assert.match(route,/if\(claimFailure\?\.code==='55000'\) return refused\(\)/);
});

test('a link sent for again by the same attempt is the same secret; other details, another attempt or no attempt is another',()=>{
 const attempt='95000000-0000-4000-8000-000000000001', details=['company','Nour','viewer',[]], key='k'.repeat(40);
 const first=attemptSecret(attempt,details,key);
 assert.match(first,linkSecretShape);
 assert.equal(attemptSecret(attempt,details,key),first);
 for(const other of [attemptSecret(attempt,['company','Nour','manager',[]],key),attemptSecret('95000000-0000-4000-8000-000000000002',details,key),attemptSecret(attempt,details,'other'),attemptSecret('guess',details,key),attemptSecret(undefined,details,key)]) {
  assert.match(other,linkSecretShape); assert.notEqual(other,first);
 }
 // Without an attempt the browser could name, each secret is new.
 assert.notEqual(attemptSecret(undefined,details,key),attemptSecret(undefined,details,key));
 assert.equal(linkAlreadyMade({code:'23505',message:'duplicate key value violates unique constraint "company_links_secret_hash_key"'}),true);
 assert.equal(linkAlreadyMade({code:'23505',message:'alreadyMember'}),false);
 assert.equal(linkAlreadyMade(null),false);
});
