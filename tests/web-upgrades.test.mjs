import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { Duplex } from 'node:stream';
import { guardUpgrades, webRequests, webUpgrade } from '../scripts/web-requests.mjs';
import { webUpgrades } from '../lib/web-upgrades.mjs';
import { screenStreamPath } from '../lib/screen-stream.mjs';
import { boardStreamPath } from '../lib/board-stream.mjs';

// ADR 0060: gtmworks's own web server takes the WebSockets it carries itself, the Screen's stream (#713) and the board's
// live changes (#840), each by its own handler, and a Company's Hermes dashboard's sockets, which go to its gate (#869);
// in development any other upgrade (the hot reload) is Next's, and in production it is ended.
test('the web server takes the Screen\'s, the board\'s and the Hermes dashboard\'s upgrades, leaves others to Next in development, and ends any other in production',()=>{
 const taken=[];
 const socket=()=>new Duplex({read(){},write(_chunk,_encoding,done){ done(); }});
 const asked=path=>new URL(path,'http://gtmworks'), request=/** @type {any} */({});
 for(const dev of [true,false]) {
  const route=webUpgrades({dev,streams:{
   [screenStreamPath]:(_request,_socket,_head,query)=>{ taken.push([dev,'screen',query.get('agent')]); },
   [boardStreamPath]:(_request,_socket,_head,query)=>{ taken.push([dev,'board',query.get('company')]); },
  },dashboard:(_request,_socket,_head,at)=>{ taken.push([dev,'dashboard',at.pathname]); }});
  const screen=socket(), board=socket(), dashboard=socket(), other=socket(), near=socket();
  assert.equal(route(asked(`${screenStreamPath}?agent=a`),request,screen,Buffer.alloc(0)),true);
  assert.equal(route(asked(`${boardStreamPath}?company=c`),request,board,Buffer.alloc(0)),true);
  // Taken here, so Next's own handler, which ends an upgrade on a path an app route matches, never sees it.
  assert.equal(route(asked('/c/rs-learning/hermes/api/ws?ticket=t'),request,dashboard,Buffer.alloc(0)),true);
  assert.equal(route(asked('/_next/webpack-hmr'),request,other,Buffer.alloc(0)),!dev);
  route(asked('/c/rs-learning/hermesx/api/ws'),request,near,Buffer.alloc(0));
  assert.equal(screen.destroyed,false);
  assert.equal(board.destroyed,false);
  assert.equal(dashboard.destroyed,false);
  assert.equal(other.destroyed,!dev,dev?'hot reload is Next\'s':'nothing else upgrades');
  assert.equal(near.destroyed,!dev);
 }
 assert.deepEqual(taken,[[true,'screen','a'],[true,'board','c'],[true,'dashboard','/c/rs-learning/hermes/api/ws'],
  [false,'screen','a'],[false,'board','c'],[false,'dashboard','/c/rs-learning/hermes/api/ws']]);
});

// #1366 (ADR 0045): a socket of a Company's Plan board Add-on goes to its own gate (lib/plan-board-gate.mjs), and a path
// that only looks like one is not taken.
test('the web server takes a Plan board socket to the Add-on\'s gate',()=>{
 const taken=[];
 const socket=()=>new Duplex({read(){},write(_chunk,_encoding,done){ done(); }});
 const asked=path=>new URL(path,'http://gtmworks'), request=/** @type {any} */({});
 for(const dev of [true,false]) {
  const route=webUpgrades({dev,streams:{},dashboard:(_request,_socket,_head,at)=>{ taken.push([dev,'dashboard',at.pathname]); },planBoard:(_request,_socket,_head,at)=>{ taken.push([dev,'plan',at.pathname]); }});
  const plan=socket(), frame=socket(), near=socket();
  assert.equal(route(asked('/c/rs-learning/plan/addon/live'),request,plan,Buffer.alloc(0)),true);
  // The frame's own address is gtmworks's page, never a socket of the Add-on.
  route(asked('/c/rs-learning/plan/live'),request,frame,Buffer.alloc(0));
  route(asked('/c/rs-learning/plan/addonx/live'),request,near,Buffer.alloc(0));
  assert.equal(plan.destroyed,false);
  assert.equal(frame.destroyed,!dev);
  assert.equal(near.destroyed,!dev);
 }
 assert.deepEqual(taken,[[true,'plan','/c/rs-learning/plan/addon/live'],[false,'plan','/c/rs-learning/plan/addon/live']]);
});

/** A raw request, sent as HTTP/1.1 bytes on its own connection: its answer until the connection ends. */
const raw = (/** @type {number} */ port, /** @type {string} */ text) => new Promise(resolve => {
 const socket = connect(port, '127.0.0.1', () => socket.write(text));
 const parts = [];
 socket.on('data', chunk => parts.push(chunk));
 socket.on('error', () => null);
 socket.on('close', () => resolve(Buffer.concat(parts).toString('utf8')));
});
const listening = async (/** @type {import('node:http').Server} */ server) => {
 await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(undefined)));
 return /** @type {import('node:net').AddressInfo} */ (server.address()).port;
};

// #3652: Next passes `//` straight to the request listener, and `new URL('//', base)` throws ERR_INVALID_URL, which
// ended the process. A raw GET // gets Next's answer and the server answers the next request.
test('a raw GET // that does not parse goes to Next, and the server answers the next request', async t => {
 const seen = [];
 const server = createServer(webRequests({ openTurnsPath: '/api/open-turns', openTurns: () => { throw new Error('not open turns'); }, next: (request, response) => { seen.push(request.url); const body = `next ${request.url}`; response.writeHead(200, { 'content-type': 'text/plain', 'content-length': Buffer.byteLength(body) }); response.end(body); } }));
 t.after(() => server.close());
 const port = await listening(server);
 const first = await raw(port, 'GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
 const second = await raw(port, 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
 assert.match(first, /^HTTP\/1\.1 200 OK\r\n/);
 assert.match(first, /\r\n\r\nnext \/\/$/);
 assert.match(second, /^HTTP\/1\.1 200 OK\r\n/);
 assert.match(second, /\r\n\r\nnext \/api\/health$/);
 assert.deepEqual(seen, ['//', '/api/health']);
 assert.match(readFileSync('scripts/web-server.mjs', 'utf8'), /webRequests\(\{ openTurnsPath, openTurns: handleOpenTurns, next: nextHandler \}\)/);
});

// #3652: the upgrade branch has the same unguarded parse. An upgrade on // is refused with 400 and never throws, and the
// server still takes a normal upgrade and answers a normal request.
test('a raw upgrade on // is refused without throwing, and a normal upgrade and request still answer', async t => {
 const taken = [];
 const upgrade = webUpgrades({ dev: false, streams: { '/live': (_request, socket, _head, query) => { taken.push(query.get('x')); socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n'); } } });
 const server = createServer((_request, response) => { response.writeHead(200, { 'content-type': 'text/plain', 'content-length': 2 }); response.end('ok'); });
 server.on('upgrade', () => { throw new Error('the guard did not take the upgrade'); });
 guardUpgrades(server, webUpgrade({ upgrade }));
 t.after(() => server.close());
 const port = await listening(server);
 const refused = await raw(port, 'GET // HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
 assert.match(refused, /^HTTP\/1\.1 400 Bad Request\r\n/);
 assert.deepEqual(taken, []);
 const accepted = await raw(port, 'GET /live?x=1 HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
 assert.match(accepted, /^HTTP\/1\.1 101 Switching Protocols\r\n/);
 assert.deepEqual(taken, ['1']);
 const normal = await raw(port, 'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
 assert.match(normal, /^HTTP\/1\.1 200 OK\r\n/);
 assert.match(normal, /\r\n\r\nok$/);
 // The server guards every upgrade, and each goes through the hold but an open page's socket to its own build (#4495).
 const wired = readFileSync('scripts/web-server.mjs', 'utf8');
 assert.match(wired, /const held = holdingUpgrades\(/);
 assert.match(wired, /guardUpgrades\(server, webUpgrade\(\{ upgrade: \(url, request, socket, head\) => url\.pathname === pageOpenPath \? \(void pageOpen\(request, socket, head\), true\) : held\(url, request, socket, head\) \}\)\);/);
});
