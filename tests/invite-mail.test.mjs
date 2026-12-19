import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailOf, inviteMail, longestNote, noteOf, sendInvite } from '../lib/invite-mail.mjs';

// #3704: an Invite link sent by email with a note. Every address used here is the test inbox, delivered@resend.dev.
const inbox='delivered@resend.dev';
const invitation={to:inbox,inviter:'Omar Abdo',company:'RS Learning',role:'Contributor',link:'http://127.0.0.1:3000/join#secret',note:'Welcome aboard!\nSee you Monday.'};
const settings={secure:false,host:'127.0.0.1',port:2525,user:'',password:'',from:{address:'plan@e2e.example.com',name:'Plan board'}};

test('a note is plain text of at most the longest length, its lines kept and its control characters dropped',()=>{
 assert.equal(noteOf(undefined),'');
 assert.equal(noteOf('   '),'');
 assert.equal(noteOf('  Hi\r\nthere\u0000\u0007  '),'Hi\nthere');
 assert.equal(noteOf('a\n\n\n\n\nb'),'a\n\nb');
 assert.equal(noteOf('x'.repeat(longestNote))?.length,longestNote);
 assert.equal(noteOf('x'.repeat(longestNote+1)),null);
 assert.equal(noteOf(42),null);
});

test('an email is one address, or nothing, or refused',()=>{
 assert.equal(emailOf(' delivered@resend.dev '),inbox);
 assert.equal(emailOf(''),'');
 assert.equal(emailOf(undefined),'');
 assert.equal(emailOf('not an address'),null);
 assert.equal(emailOf('a@b.co\r\nBcc: x@y.zz'),null);
});

test('the invitation names who invited, the Role, the note quoted and the link on a line of its own',()=>{
 const {subject,text}=inviteMail(invitation);
 assert.equal(subject,'Omar Abdo invited you to RS Learning on gtmworks');
 assert.match(text,/^Omar Abdo invited you to join RS Learning on gtmworks as Contributor\./);
 assert.match(text,/Omar Abdo wrote:\n> Welcome aboard!\n> See you Monday\./);
 assert.ok(text.split('\n').includes(invitation.link));
 assert.doesNotMatch(inviteMail({...invitation,note:''}).text,/wrote:/);
});

test('the invitation goes to the one address through the install\'s sending service and says so',async()=>{
 const sent=[];
 const answer=await sendInvite(invitation,{settings,send:async(used,{to,message})=>{ sent.push({used,to,message}); }});
 assert.equal(answer,'sent');
 assert.equal(sent.length,1);
 assert.equal(sent[0].to,inbox);
 assert.match(sent[0].message,/^From: Plan board <plan@e2e\.example\.com>/);
 assert.match(sent[0].message,/\r\nTo: <delivered@resend\.dev>\r\n/);
});

test('with no sending service nothing is sent, and a service that refuses is told as not sent',async()=>{
 assert.equal(await sendInvite(invitation,{settings:null,send:async()=>{ throw new Error('must not send'); }}),'notSet');
 assert.equal(await sendInvite(invitation,{settings,send:async()=>{ throw new Error('550 no such mailbox'); }}),'notSent');
});
