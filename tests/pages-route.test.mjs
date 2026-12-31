import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pagesRoute } from '../lib/pages-route.mjs';

// The gateway's file while two versions of the pages run (#4495). nginx's own reading of it, with two real versions behind
// it, is the isolated proof's (./ci.sh install pages-switch).
const base=readFileSync('scripts/install-nginx.conf','utf8');
const old='gtmworks-install-web-1', next='gtmworks-install-web-2', build='g0123456789abcdef01234567';

test('with one version serving, every request to the app names its container and nothing else changes',()=>{
 const one=pagesRoute(base,{serving:old});
 assert.equal(one.replaceAll(`${old}:3000`,'web:3000'),base);
 assert.doesNotMatch(one,/web:3000;/);
 assert.equal(one.match(new RegExp(`${old}:3000`,'g'))?.length,base.match(/set \$web web:3000;/g)?.length);
});

test('with two, everything is the serving one\'s but what a page of the kept build asks its own build for, and each backs the other',()=>{
 const two=pagesRoute(base,{serving:next,kept:old,keptBuild:build});
 assert.doesNotMatch(two,/ web:3000/,'no request goes by the name both containers have');
 assert.match(two,new RegExp(`upstream pages_serving \\{ zone pages_serving 64k; server ${next}:3000 resolve [^;]*; server ${old}:3000 resolve backup; \\}`));
 assert.match(two,new RegExp(`upstream pages_kept \\{ zone pages_kept 64k; server ${old}:3000 resolve [^;]*; server ${next}:3000 resolve backup; \\}`));
 assert.match(two,new RegExp(`map \\$pages_build \\$pages_page \\{ default pages_serving; "${build}" pages_kept; \\}`));
 assert.match(two,new RegExp(`map "\\$uri \\$arg_dpl" \\$pages_socket \\{ default pages_serving; "/api/page-open ${build}" pages_kept; \\}`));
 assert.match(two,/location \/ \{ set \$web \$pages_page; proxy_pass http:\/\/\$web; \}/);
 // A write that was sent is never sent again: nginx passes on only what never reached the first (its default), here made no looser.
 assert.doesNotMatch(two,/non_idempotent/);
 // The files a page asks for by a name that carries their content (the Plan board's own and the Device app's, #5783) are asked
 // of the other version when the serving one has none of that name, before the location that takes the rest of the board.
 assert.equal(two.match(/http_404/g)?.length,1);
 const files=new RegExp(two.match(/location ~ (\^\S*_next\/static\/device\S*) /)?.[1]??'none');
 for(const file of ['/_next/static/device/main-BEAcfHZg.js','/c/acme/plan/addon/assets/0a1b/board.mjs']) assert.match(file,files);
 for(const other of ['/_next/static/chunks/main.js','/c/acme/plan/addon','/c/acme/conversations']) assert.doesNotMatch(other,files);
 assert.ok(two.indexOf('plan/addon/assets/')<two.indexOf('(hermes|plan/addon)'));
 // Every address a client may claim is stripped as before: no header line changed.
 const headers=(/** @type {string} */ text)=>text.split('\n').filter(line=>/proxy_set_header|add_header/.test(line));
 assert.deepEqual(headers(two),headers(base));
});

test('a route that would mix the two, or cannot be made, is refused',()=>{
 for(const route of [{serving:'web'},{serving:''},{serving:'a b'},{serving:next,kept:next,keptBuild:build},{serving:next,kept:old},{serving:next,kept:old,keptBuild:'x" web:3000; "'}])
  assert.throws(()=>pagesRoute(base,/** @type {any} */(route)),JSON.stringify(route));
 assert.throws(()=>pagesRoute('server { listen 8080; }',{serving:next}),/does not have the locations/);
});
