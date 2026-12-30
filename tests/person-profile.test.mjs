import assert from 'node:assert/strict';
import test from 'node:test';
import { profileOf } from '../lib/person-profile.mjs';

// #2582: a person's username and bio, the About form's rules (Trello's wording: "Username is required", "Use lowercase
// letters, numbers and underscores only"), checked by the account route before the database's own checks.

test('a username of lowercase letters, numbers and underscores is kept, and a bio with it',()=>{
 assert.deepEqual(profileOf({username:'omar_2',bio:'Marketing lead'}),{ok:true,username:'omar_2',bio:'Marketing lead'});
});
test('a username is trimmed, and a bio of nothing but space is no bio',()=>{
 assert.deepEqual(profileOf({username:'  nada  ',bio:'  \n '}),{ok:true,username:'nada',bio:null});
 assert.deepEqual(profileOf({username:'nada'}),{ok:true,username:'nada',bio:null});
});
test('no username is refused as required, whatever is in the bio',()=>{
 for(const username of [undefined,null,'','   ',5]) assert.deepEqual(profileOf({username,bio:'x'}),{ok:false,error:'usernameRequired'});
});
test('a username with a capital, a space, a dash, an @ or an accented letter is refused as invalid',()=>{
 for(const username of ['Omar','o m','o-m','@omar','žofie','omar.x']) assert.deepEqual(profileOf({username}),{ok:false,error:'usernameInvalid'},username);
});
test('a username longer than 30 is refused as invalid, and 30 is kept',()=>{
 assert.equal(profileOf({username:'a'.repeat(31)}).error,'usernameInvalid');
 assert.equal(profileOf({username:'a'.repeat(30)}).ok,true);
});
test('a bio longer than 500 characters is refused, and 500 is kept; it is counted in characters, not bytes',()=>{
 assert.deepEqual(profileOf({username:'a',bio:'ő'.repeat(501)}),{ok:false,error:'bioTooLong'});
 assert.equal(profileOf({username:'a',bio:'ő'.repeat(500)}).ok,true);
});
test('a bio that is not text is refused',()=>{
 assert.deepEqual(profileOf({username:'a',bio:{}}),{ok:false,error:'bioInvalid'});
});

// #3418: Your profile's name and photo. A name is trimmed, never empty and at most 80 characters (the database's
// set_name says the same); a photo is a PNG, JPEG or WebP image of at most 2 MB, told by its own bytes, never by a name
// or a type the browser sent.
import { nameOf, photoOf, longestPhoto, photoHref } from '../lib/person-profile.mjs';
test('a name is trimmed and kept; an empty or blank one is refused as required',()=>{
 assert.deepEqual(nameOf('  Salma Adel \n'),{ok:true,name:'Salma Adel'});
 assert.deepEqual(nameOf('Žofie'),{ok:true,name:'Žofie'});
 for(const name of [undefined,null,'','   ',5,{}]) assert.deepEqual(nameOf(name),{ok:false,error:'nameRequired'},String(name));
});
test('a name longer than 80 characters is refused, and 80 is kept, counted in characters',()=>{
 assert.deepEqual(nameOf('ő'.repeat(81)),{ok:false,error:'nameTooLong'});
 assert.equal(nameOf('ő'.repeat(80)).ok,true);
});
const png=Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13]);
const jpeg=Uint8Array.from([0xff,0xd8,0xff,0xe0,0,16]);
const webp=Uint8Array.from([...Buffer.from('RIFF'),0,0,0,0,...Buffer.from('WEBPVP8 ')]);
test('a PNG, a JPEG and a WebP are photos, each told by its bytes',()=>{
 assert.deepEqual(photoOf(png),{ok:true,type:'image/png',ext:'png'});
 assert.deepEqual(photoOf(jpeg),{ok:true,type:'image/jpeg',ext:'jpg'});
 assert.deepEqual(photoOf(webp),{ok:true,type:'image/webp',ext:'webp'});
});
test('a file that is not an image is refused as not an image, whatever it is called',()=>{
 for(const bytes of [Buffer.from('%PDF-1.7'),Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),Buffer.from('GIF89a'),new Uint8Array(0)]) assert.deepEqual(photoOf(bytes),{ok:false,error:'photoNotImage'});
});
test('a photo over 2 MB is refused as too large; 2 MB is kept',()=>{
 assert.equal(longestPhoto,2*1024*1024);
 const big=new Uint8Array(longestPhoto+1); big.set(png);
 assert.deepEqual(photoOf(big),{ok:false,error:'photoTooLarge'});
 const most=new Uint8Array(longestPhoto); most.set(png);
 assert.equal(photoOf(most).ok,true);
});
test('a photo\'s address names its person and changes when the photo does; no photo has none',()=>{
 const person='3a000000-0000-0000-0000-000000000011';
 assert.equal(photoHref(person,null),null);
 const one=photoHref(person,`${person}/${'a'.repeat(32)}.png`), two=photoHref(person,`${person}/${'b'.repeat(32)}.webp`);
 assert.match(one,new RegExp(`^/api/profile/photo/${person}\\?v=`));
 assert.notEqual(one,two);
});
