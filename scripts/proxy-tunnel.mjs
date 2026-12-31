import { createServer } from 'node:http';
import { connect } from 'node:net';

// The browser's way to the proxy suite's public origin with no port (#2921): Playwright's browser sends every request
// for https://app.gtmworks.test through this tunnel (playwright.proxy.config.ts), and the tunnel opens
// app.gtmworks.test:443 on the local Caddy's own port (tests/lane.mjs proxyPort). The address stays the one a public
// install has, https on 443 with no port in it, while nothing on the machine binds 443, which a runner's own listener
// can hold (run 48948852146). Any other host or port is refused and named.
//   node scripts/proxy-tunnel.mjs <host> <listen port> <caddy port>
// It listens on 127.0.0.1, or on the loopback address PROXY_TUNNEL_HOST names (a test's own, tests/lane.mjs ownAddress, #5634).
const [host, listenPort, caddyPort] = process.argv.slice(2);
const listenHost = process.env.PROXY_TUNNEL_HOST || '127.0.0.1';
if (!host || !Number(listenPort) || !Number(caddyPort)) {
 console.error('usage: node scripts/proxy-tunnel.mjs <host> <listen port> <caddy port>');
 process.exit(2);
}
const server = createServer((request, response) => {
 console.error(`proxy tunnel: refused ${request.method} ${request.url}: only CONNECT ${host}:443 is served`);
 response.writeHead(403).end();
});
server.on('connect', (request, client, head) => {
 if (request.url !== `${host}:443`) {
  console.error(`proxy tunnel: refused CONNECT ${request.url}: only ${host}:443 is served`);
  client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  return;
 }
 const upstream = connect(Number(caddyPort), '127.0.0.1', () => {
  client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  if (head.length) upstream.write(head);
  upstream.pipe(client);
  client.pipe(upstream);
 });
 const close = () => { upstream.destroy(); client.destroy(); };
 upstream.on('error', close);
 client.on('error', close);
});
server.listen(Number(listenPort), listenHost, () => console.log(`proxy tunnel: ${host}:443 -> 127.0.0.1:${caddyPort}, on ${listenHost}:${listenPort}`));
