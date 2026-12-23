import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { passwordProblem, passwordNeedsSecondStep, PASSWORD_MIN_LENGTH } from '../lib/password.mjs';
import { firstRunInput } from '../lib/first-run-input.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';

const en=appMessages;

test('a password needs at least 10 characters and a matching confirmation', () => {
 assert.equal(PASSWORD_MIN_LENGTH,10);
 assert.equal(passwordProblem('','') ,'passwordTooShort');
 assert.equal(passwordProblem('a'.repeat(9),'a'.repeat(9)),'passwordTooShort');
 assert.equal(passwordProblem('a'.repeat(10),'a'.repeat(10)),null);
 // Characters, not bytes or UTF-16 units: nine Arabic letters are too short, ten are enough.
 assert.equal(passwordProblem('كلمةسرقصي','كلمةسرقصي'),'passwordTooShort');
 assert.equal(passwordProblem('كلمةسرقصير','كلمةسرقصير'),null);
 assert.equal(passwordProblem('🔑'.repeat(9),'🔑'.repeat(9)),'passwordTooShort');
 assert.equal(passwordProblem('a'.repeat(10),'b'.repeat(10)),'passwordsDoNotMatch');
 // Without a confirmation field (sign-in), only the length counts.
 assert.equal(passwordProblem('a'.repeat(10)),null);
});

test('a password the auth service would refuse for its length is refused before a link is spent on it, counted as the service counts', () => {
 assert.equal(passwordProblem('a'.repeat(72),'a'.repeat(72)),null);
 assert.equal(passwordProblem('a'.repeat(73),'a'.repeat(73)),'passwordTooLong');
 assert.equal(passwordProblem('م'.repeat(36),'م'.repeat(36)),null);
 assert.equal(passwordProblem('م'.repeat(37),'م'.repeat(37)),'passwordTooLong');
 // The link is claimed, and the Member's other sessions ended, only after the rule.
 const route=readFileSync('app/password/submit/route.ts','utf8');
 assert.ok(route.indexOf('passwordProblem(password')<route.indexOf("rpc('claim_password_link'"));
});

test('the short-password message names the rule', () => {
 assert.equal(en.passwordTooShort,'Use at least 10 characters for your password.');
 for(const key of ['passwordsDoNotMatch','wrongEmailOrPassword','tooManySignInAttempts','forgotPassword','setNewPassword','passwordSaved','forgotPasswordAsk','passwordLinkNeedsNew']) {
  assert.ok(en[key]?.trim(),`en has ${key}`);
 }
});

test('first run takes a password with its confirmation and refuses a short or mismatched one', () => {
 const form=values=>{ const data=new FormData(); for(const [key,value] of Object.entries(values)) data.set(key,value); return data; };
 const base={name:'Owner',email:'owner@example.com',company:'Company',password:'long-enough-1',confirm:'long-enough-1'};
 assert.deepEqual(firstRunInput(form(base)),{name:'Owner',email:'owner@example.com',company:'Company',password:'long-enough-1'});
 // The password is kept exactly as typed: spaces are characters too.
 assert.equal(firstRunInput(form({...base,password:' spaced pw ',confirm:' spaced pw '}))?.password,' spaced pw ');
 assert.equal(firstRunInput(form({...base,password:'short',confirm:'short'})),null);
 assert.equal(firstRunInput(form({...base,confirm:'something-else'})),null);
 assert.equal(firstRunInput(form({...base,password:undefined,confirm:undefined})),null);
});

test('the auth service enforces the same rule, a 24 hour sign-in link and a 30 day session', () => {
 const config=readFileSync('supabase/config.toml','utf8');
 assert.match(config,/^minimum_password_length = 10$/m);
 assert.match(config,/^otp_expiry = 86400$/m);
 const sessions=config.split(/^\[auth\.sessions\][ \t]*$/m)[1]?.split(/^\[/m)[0];
 assert.ok(sessions,'the sessions section is enabled');
 assert.match(sessions,/^timebox = "720h"$/m);
 const install=readFileSync('docker-compose.install.yml','utf8');
 assert.match(install,/^\s+GOTRUE_PASSWORD_MIN_LENGTH: "10"$/m);
 assert.match(install,/^\s+GOTRUE_SESSIONS_TIMEBOX: 720h$/m);
});

test('the install guide describes the password first run and how people join and recover a password', () => {
 const readme=readFileSync('docs/install.md','utf8').replace(/\s+/g,' ');
 const install=readme.split('## Install')[1].split('## Update')[0];
 assert.ok(install.includes('On a fresh install, enter your name, email, a password of at least 10 characters (twice) and your first company name; you are signed in at once, with no email step.'));
 assert.ok(install.includes('People join by Invite link, and a forgotten password is a password link an Administrator or a Manager makes from the Team page, or `gtmworks company password-link` on the server for a Company\'s last Administrator.'));
 assert.doesNotMatch(install,/\b(local inbox|mailbox|8025)\b/);
 assert.doesNotMatch(install,/follow the sign-in link/);
});

// A person with a verified authenticator signs in with a password at the first level (aal1); the auth service refuses
// to change their password until this session has passed the second step too (aal2), and so does the form.
test('a person with a verified second step passes it in this session before a password change', () => {
 assert.equal(passwordNeedsSecondStep({currentLevel:'aal1',nextLevel:'aal2'}),true);
 assert.equal(passwordNeedsSecondStep({currentLevel:'aal2',nextLevel:'aal2'}),false);
 assert.equal(passwordNeedsSecondStep({currentLevel:'aal1',nextLevel:'aal1'}),false);
 // Unknown levels leave the decision to the auth service, which refuses an aal1 password change on its own.
 assert.equal(passwordNeedsSecondStep(null),false);
});

test('the set-password form verifies the code before it sends the password, and shows the auth service refusal', () => {
 const form=readFileSync('app/set-password-form.tsx','utf8');
 const at=text=>{ const index=form.indexOf(text); assert.notEqual(index,-1,text); return index; };
 assert.ok(at('getAuthenticatorAssuranceLevel()')<at('mfa.challenge(')&&at('mfa.challenge(')<at('mfa.verify(')&&at('mfa.verify(')<at('updateUser('),'level, challenge, verify, then the password');
 assert.match(form,/passwordNeedsSecondStep\(/);
 assert.match(form,/'insufficient_aal'/);
 assert.match(form,/t\('verificationCode'\)/);
 for(const key of ['passwordNeedsVerificationCode','verificationCode','incorrectCodeTryAgain','couldNotStartVerification']) {
  assert.ok(en[key]?.trim(),`en has ${key}`);
 }
});
