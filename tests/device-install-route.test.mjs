import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as contract from '../lib/device-contract.mjs';
import { deviceCookie } from '../lib/device-screens.mjs';
import { deviceAppCookie, installPath, installSaid, markOf, originOf } from '../desktop/src/address.mjs';
import { routePermissions } from '../lib/route-permissions.mjs';

// #5782: what an install tells the Desktop program, and that the program reads it. A cookie and an address each side writes for
// itself, since a program and an install are on releases of their own.
const file = 'app/api/device/v1/install/route.ts';
const route = {};
runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext } }).outputText,
 { exports: route, require: name => { assert.equal(name, '@/lib/device-contract.mjs', 'it reads nothing else'); return contract; }, Response });

test('GET /api/device/v1/install is anyone\'s, and answers the name, the release and the contract\'s version alone', async () => {
 assert.deepEqual(routePermissions[file], { GET: 'public' });
 const before = { APP_ORIGIN: process.env.APP_ORIGIN, GTMWORKS_VERSION: process.env.GTMWORKS_VERSION };
 try {
  for (const [version, release] of [['1.4.2', 'v1.4.2'], ['main', 'main'], ['', 'source']]) {
   Object.assign(process.env, { APP_ORIGIN: 'https://gtmworks.example.com', GTMWORKS_VERSION: version });
   const answer = route.GET();
   assert.equal(answer.status, 200);
   assert.equal(answer.headers.get('cache-control'), 'no-store');
   const body = await answer.text();
   assert.deepEqual(JSON.parse(body), { name: 'gtmworks.example.com', release, contract: 1 });
   assert.deepEqual(installSaid(body), JSON.parse(body), 'the program reads it');
  }
 } finally { for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value; }
});

test('the program asks the route by its address and sets the cookie the install reads', () => {
 assert.equal(`app${installPath}/route.ts`, file);
 assert.deepEqual(deviceAppCookie, { name: deviceCookie, value: 'on' });
 assert.deepEqual(contract.deviceAppCookie, deviceAppCookie);
});

test('the program takes an install with fields added since, and no answer that is not an install\'s', () => {
 assert.deepEqual(installSaid('{"name":" North\\n Studio ","release":"v9.0.0","contract":2,"later":true}'), { name: 'North Studio', release: 'v9.0.0', contract: 2 });
 for (const body of ['', '<html>', 'null', '[]', '{}', '{"name":"","release":"v1.0.0","contract":1}', '{"name":"x","release":"v1.0.0"}', '{"name":"x","contract":1}', '{"name":"x","release":"v1.0.0","contract":"1"}']) assert.equal(installSaid(body), null, body);
});

test('an address is taken as people write it: HTTPS alone, but on this computer', () => {
 for (const [typed, origin] of [
  ['gtmworks.example.com', 'https://gtmworks.example.com'], [' https://GTMworks.example.com/c/a-company/chats?x=1#y ', 'https://gtmworks.example.com'],
  ['https://me:word@gtmworks.example.com:8443', 'https://gtmworks.example.com:8443'], ['localhost:3000', 'http://localhost:3000'],
  ['http://127.0.0.1:3000/', 'http://127.0.0.1:3000'], ['http://[::1]:3000', 'http://[::1]:3000'], ['https://localhost', 'https://localhost'],
 ]) assert.deepEqual(originOf(typed), { origin }, typed);
 for (const typed of ['http://gtmworks.example.com', 'http://10.0.0.4:3000', 'http://localhost.example.com', 'http://127.0.0.1.example.com']) assert.deepEqual(originOf(typed), { problem: 'notHttps' }, typed);
 for (const typed of ['', '  ', 'two words', 'https://', 'ftp://gtmworks.example.com', 'file:///etc/hosts', 'javascript://x']) assert.deepEqual(originOf(typed), { problem: 'invalid' }, typed);
});

test('an install\'s mark is one or two letters of its name, in any writing', () => {
 for (const [name, mark] of [['North Studio', 'NS'], ['gtmworks.example.com', 'GE'], ['Lumen', 'LU'], ['École de l’eau', 'ÉD'], ['7', '7'], ['—', '?']]) assert.equal(markOf(name), mark, name);
});

// The vendor's page is the browser's to open, which may never have been signed in to this install (app/api/apps/callback).
test('an App\'s way back in a browser with no sign-in goes to sign-in and keeps the vendor\'s answer', async () => {
 const callback = {}, { NextRequest, NextResponse } = createRequire(import.meta.url)('next/server');
 const given = {
  'next/server': { NextRequest, NextResponse },
  '@/lib/supabase': { supabase: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) },
  '@/lib/app-origin.mjs': { appUrl: path => new URL(path, 'https://gtmworks.example.com') },
  '@/lib/settings-sections.mjs': {}, '@/lib/route-permissions.mjs': {},
  '@/lib/company-apps.mjs': { finishCompanyAppSignIn: () => assert.fail('nothing is finished for nobody') },
 };
 runInNewContext(ts.transpileModule(readFileSync('app/api/apps/callback/[app]/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext } }).outputText, { exports: callback, require: name => given[name], URL });
 const back = '/api/apps/callback/canva?code=a%2Fb&state=s-1';
 const sent = await callback.GET(new NextRequest(`http://web:3000${back}`), { params: Promise.resolve({ app: 'canva' }) });
 assert.equal(sent.status, 303);
 const to = new URL(sent.headers.get('location'));
 assert.equal(to.origin + to.pathname, 'https://gtmworks.example.com/sign-in');
 assert.equal(to.searchParams.get('next'), back);
});
