// Update now (#443, #917) on a real install: the install owner, the first run's Owner, signed in with their password
// through the gateway, asks for an update exactly as /api/install-update does (request_install_update_receipt, as that
// person), and reads the state, attempt and generation that one request recorded (#3168).
// Run with node from the install machine's network: `request` asks and prints the state it left; `refused` expects the
// switch to refuse it; `read` prints the state the install owner reads; `use` marks the install used, as the app's
// proxy does on each of a person's actions (#2889). A request that tries to name a version is refused
// by the database, whatever it says.
import assert from 'node:assert/strict';

const origin=process.env.APP_ORIGIN||'http://localhost:3000';
const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
assert.ok(anon,'NEXT_PUBLIC_SUPABASE_ANON_KEY');
const signIn=await fetch(`${origin}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:anon,'content-type':'application/json'},
 body:JSON.stringify({email:'proxy-owner@example.com',password:'proxy-owner-password'})});
assert.equal(signIn.status,200,'the Owner signs in');
const {access_token:token}=await signIn.json();
const rpc=(name,body={})=>fetch(`${origin}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:anon,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(body)});
const step=process.argv[2];
if(step==='request') {
 const named=await rpc('request_install_update_receipt',{version:'v0.0.0',channel:'main'});
 assert.ok(named.status>=400,`a request that names a version is refused (${named.status})`);
 const asked=await rpc('request_install_update_receipt');
 assert.equal(asked.status,200,`the install owner's request is recorded (${asked.status})`);
 // The receipt answers the request's state, attempt and generation; the install check compares the state alone, as the
 // request function answered it before #3168.
 const receipt=await asked.json();
 assert.equal(receipt.state,'requested',`the request is recorded (${JSON.stringify(receipt)})`);
 console.log(receipt.state);
} else if(step==='refused') {
 const asked=await rpc('request_install_update_receipt');
 assert.equal(asked.status,403,`the request is refused (${asked.status})`);
 assert.match(await asked.text(),/updateButtonOff/);
 console.log('refused');
} else if(step==='read') {
 const read=await rpc('install_update');
 assert.equal(read.status,200);
 const state=await read.json();
 console.log(`${state.state} ${state.version??''} ${state.button?'button-on':'button-off'}`);
} else if(step==='use') {
 const marked=await rpc('note_install_use');
 assert.ok(marked.ok,`the Owner marks the install used (${marked.status})`);
 console.log('used');
} else throw new Error(`usage: request | refused | read | use, not ${step}`);
