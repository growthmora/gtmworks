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
test('a username with a capital, a space, a dash, an @ or an Arabic letter is refused as invalid',()=>{
 for(const username of ['Omar','o m','o-m','@omar','عمر','omar.x']) assert.deepEqual(profileOf({username}),{ok:false,error:'usernameInvalid'},username);
});
test('a username longer than 30 is refused as invalid, and 30 is kept',()=>{
 assert.equal(profileOf({username:'a'.repeat(31)}).error,'usernameInvalid');
 assert.equal(profileOf({username:'a'.repeat(30)}).ok,true);
});
test('a bio longer than 500 characters is refused, and 500 is kept; it is counted in characters, not bytes',()=>{
 assert.deepEqual(profileOf({username:'a',bio:'ع'.repeat(501)}),{ok:false,error:'bioTooLong'});
 assert.equal(profileOf({username:'a',bio:'ع'.repeat(500)}).ok,true);
});
test('a bio that is not text is refused',()=>{
 assert.deepEqual(profileOf({username:'a',bio:{}}),{ok:false,error:'bioInvalid'});
});
