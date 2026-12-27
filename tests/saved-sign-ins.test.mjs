import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { addSignIn, changeSignIn, readSignIns, removeSignIn } from '../lib/engine/saved-sign-ins.mjs';
import { signInSite, siteWords } from '../lib/sign-in-site.mjs';

// #5403 (ADR 0098): the Company's saved sign-ins, asked of Hermes's own vault over the management listener's socket.
const connection=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const secret='correct horse battery 5403';
const shop={handle:'vault_shop',origin:'https://shop.example',name:'ads@example.com',password:secret};
async function withVault(run,items=[]) {
 const fake=await fakeHermes(); const {vault}=fake.settings.chat; vault.items=items.map(item=>({...item}));
 try { await run(connection(fake),vault,fake); } finally { await fake.close(); }
}
const calls=fake=>fake.settings.screenCalls.map(call=>call.method);

test('a site is the origin of what was typed, and anything that is no website is none',()=>{
 for(const [typed,site] of [
  ['https://shop.example/login?next=/a#b','https://shop.example'],[' shop.example ','https://shop.example'],['Shop.Example:8443/x','https://shop.example:8443'],
  ['http://intranet:8080/a','http://intranet:8080'],['https://me:pw@shop.example/','https://shop.example'],['https://shop.example:443','https://shop.example'],
  ['shop.example/@me','https://shop.example'],
  ['',null],['shop',null],['my shop.example',null],['me@shop.example',null],['ftp://shop.example',null],['javascript:alert(1)',null],[null,null],[`https://${'a.'.repeat(130)}example`,null]]) assert.equal(signInSite(typed),site,String(typed));
 assert.deepEqual([siteWords('https://shop.example'),siteWords('http://shop.example')],['shop.example','http://shop.example']);
});

test('the list has each saved sign-in\'s site, name, label and day, no password, and nothing that is not a sign-in of the Company\'s own vault',()=>withVault(async(engine,_,fake)=>{
 const read=await readSignIns(engine);
 assert.deepEqual(read,{state:'found',signIns:[{id:'vault_shop',site:'https://shop.example',name:'ads@example.com',label:'',savedAt:'2026-12-01T09:30:00.123Z',revision:0},
  {id:'vault_two',site:'https://shop.example',name:'finance@example.com',label:'The finance account',savedAt:'2026-12-01T09:30:00.123Z',revision:3}]});
 assert.doesNotMatch(JSON.stringify(read),new RegExp(secret));
 assert.deepEqual(fake.settings.screenCalls.map(call=>[call.method,call.params.profile]),[['vault.list','default']]);
},[shop,{...shop,handle:'vault_two',name:'finance@example.com',label:'The finance account',revision:3}]));

test('no sign-in, a vault that cannot be opened and an Engine that does not answer are told apart, and nothing is written to a vault that cannot be opened',()=>withVault(async(engine,vault,fake)=>{
 assert.deepEqual(await readSignIns(engine),{state:'found',signIns:[]});
 vault.unopened=true; fake.settings.screenCalls.length=0;
 assert.deepEqual(await readSignIns(engine),{state:'unopened'});
 assert.deepEqual(await addSignIn(engine,{site:'https://shop.example',name:'a@example.com',password:secret}),{state:'unopened'});
 assert.deepEqual(await changeSignIn(engine,{id:'x',revision:0,password:secret}),{state:'unopened'});
 assert.deepEqual(await removeSignIn(engine,{id:'x'}),{state:'unopened'});
 assert.deepEqual([...new Set(calls(fake))],['vault.list']);
 for(const away of [{key:'wrong-key'},{managementAddress:'http://127.0.0.1:9'}]) {
  assert.deepEqual(await readSignIns({...engine,...away}),{state:'unreachable'});
  assert.deepEqual(await addSignIn({...engine,...away},{site:'https://shop.example',name:'a',password:secret}),{state:'unreachable'});
 }
}));

test('a sign-in is added with its label, or its site\'s host for one, and the kind of name Hermes gives it',()=>withVault(async(engine,vault,fake)=>{
 assert.deepEqual(await addSignIn(engine,{site:'https://shop.example',name:'ads@example.com',password:secret,label:'Ads'}),{state:'added',site:'https://shop.example'});
 assert.deepEqual(await addSignIn(engine,{site:'https://shop.example',name:'555 010 0199',password:secret}),{state:'added',site:'https://shop.example'});
 assert.deepEqual(await addSignIn(engine,{site:'https://shop.example',name:'123456',password:secret}),{state:'added',site:'https://shop.example'});
 assert.deepEqual(vault.items.map(({origin,name,label,password})=>[origin,name,label,password]),
  [['https://shop.example','ads@example.com','Ads',secret],['https://shop.example','555 010 0199','shop.example',secret],['https://shop.example','123456','shop.example',secret]]);
 assert.deepEqual(fake.settings.screenCalls.filter(call=>call.method==='vault.add').map(call=>call.params.secret.identifier_type),['email','phone','username']);
 // The Agents tell sign-ins apart by site and name, so a second of the same two is refused and the first is left as it is.
 assert.deepEqual(await addSignIn(engine,{site:'https://shop.example',name:'123456',password:'another'}),{state:'same'});
 assert.equal(vault.items.length,3); assert.equal(vault.items[2].password,secret);
}));

test('a change sends only what was given, over the sign-in as it was read, and never takes the site and name of another',()=>withVault(async(engine,vault)=>{
 assert.deepEqual(await changeSignIn(engine,{id:'vault_shop',revision:0,password:'new one'}),{state:'changed',site:'https://shop.example'});
 assert.deepEqual(vault.items[0],{...shop,password:'new one',revision:1});
 assert.deepEqual(await changeSignIn(engine,{id:'vault_shop',revision:1,name:'ads2@example.com',label:'Ads'}),{state:'changed',site:'https://shop.example'});
 assert.deepEqual(vault.items[0],{...shop,password:'new one',name:'ads2@example.com',label:'Ads',revision:2});
 // Someone else changed it since it was read: nothing is written over theirs.
 assert.deepEqual(await changeSignIn(engine,{id:'vault_shop',revision:1,password:'late'}),{state:'changedSince'});
 assert.deepEqual(await changeSignIn(engine,{id:'vault_shop',revision:2,name:'finance@example.com'}),{state:'same'});
 assert.deepEqual(await changeSignIn(engine,{id:'gone',revision:0,password:'x'}),{state:'gone'});
 assert.equal(vault.items[0].password,'new one'); assert.deepEqual(vault.items[1],{...shop,handle:'vault_two',name:'finance@example.com'});
},[shop,{...shop,handle:'vault_two',name:'finance@example.com'}]));

test('one is removed alone, its site told by the Engine, and one already gone says so',()=>withVault(async(engine,vault)=>{
 assert.deepEqual(await removeSignIn(engine,{id:'vault_shop'}),{state:'removed',site:'https://shop.example'});
 assert.deepEqual(vault.items.map(item=>item.handle),['vault_two']);
 assert.deepEqual(await removeSignIn(engine,{id:'vault_shop'}),{state:'gone'});
 // What is not a sign-in of the Company's own vault is not this page's to touch.
 assert.deepEqual(await removeSignIn(engine,{id:'card_1'}),{state:'gone'});
},[shop,{...shop,handle:'vault_two',name:'finance@example.com'}]));

test('a write whose answer was lost is looked for before anything is said of it',()=>withVault(async(engine,vault)=>{
 vault.lost=true; assert.deepEqual(await addSignIn(engine,{site:'https://b.example',name:'b',password:secret}),{state:'added',site:'https://b.example'});
 vault.lost=true; assert.deepEqual(await changeSignIn(engine,{id:'vault_shop',revision:0,password:'new one'}),{state:'changed',site:'https://shop.example'});
 vault.lost=true; assert.deepEqual(await removeSignIn(engine,{id:'vault_shop'}),{state:'removed',site:'https://shop.example'});
 assert.deepEqual(vault.items.map(item=>item.origin),['https://b.example']);
},[shop]));
