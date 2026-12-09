import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

// The work sandbox image ships sandbox/sitecustomize.py, so a Python command server whose library opens
// http.client.HTTPSConnection itself — mcp-server-odoo's JSON-2 and XML-RPC transports do — reaches a public HTTPS host
// through the Company's exit, as Node's servers already do by NODE_USE_ENV_PROXY (#2252). These tests run the module in
// this machine's python3 against a stand-in exit on loopback: it records the CONNECT it is sent and the TLS ClientHello
// that follows, and answers neither, because the tunnel's answer needs the real exit and is proved from a real sandbox by
// the install job (scripts/check-install-sandbox-exit.mjs).
const sandbox = fileURLToPath(new URL('../sandbox', import.meta.url));

/** A session's environment with the stand-in exit named and every other proxy of this machine dropped. */
const environment = (proxy, noProxy) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/_proxy$/i.test(name)));
  return { ...env, PYTHONPATH: sandbox, HTTPS_PROXY: proxy, https_proxy: proxy, NO_PROXY: noProxy, no_proxy: noProxy };
};

/** The six bytes a connection opens with, destroyed as soon as they arrive: a TLS host that never answers the handshake. */
const recordHello = (socket, first = Buffer.alloc(0), onHello = () => {}) => {
  let hello = first;
  const read = chunk => {
    hello = Buffer.concat([hello, chunk]);
    if (hello.length < 6) return;
    socket.off('data', read);
    onHello(hello.subarray(0, 6).toString('hex'));
    socket.destroy();
  };
  socket.on('data', read);
  if (hello.length) read(Buffer.alloc(0));
};

/**
 * A stand-in on loopback. `exit` is one an HTTPS client tunnels through: it records each CONNECT head, answers 200, and
 * records the TLS ClientHello after it. A host is one connected to directly: it records the ClientHello as its first
 * bytes. Either answers nothing, so the client's own TLS handshake stops there.
 */
const standIn = ({ exit = true } = {}) => new Promise(resolve => {
  const heads = [], hellos = [], sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    if (!exit) return recordHello(socket, Buffer.alloc(0), hello => hellos.push(hello));
    let head = Buffer.alloc(0);
    const ask = chunk => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) return;
      socket.off('data', ask);
      heads.push(head.subarray(0, end).toString('latin1').split('\r\n')[0]);
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      recordHello(socket, head.subarray(end + 4), hello => hellos.push(hello));
    };
    socket.on('data', ask);
  });
  server.listen(0, '127.0.0.1', () => resolve({
    port: server.address().port, heads, hellos,
    close: () => new Promise(done => { for (const socket of sockets) socket.destroy(); server.close(done); }),
  }));
});

/** Runs python with a session's environment, while this process answers on the stand-in. */
const python = (code, env) => new Promise(resolve => {
  const child = spawn('python3', ['-c', code], { env });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const timer = setTimeout(() => child.kill(), 30000);
  child.on('close', status => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
});
const clientHello = hello => /^1603(01|02|03|04)[0-9a-f]{4}01$/.test(hello);
// CPython 3.11 writes the tunnel request as HTTP/1.0 and 3.12 as HTTP/1.1; the destination is what is asserted.
const tunnels = heads => heads.map(head => head.replace(/ HTTP\/1\.[01]$/, ''));
/** A port on loopback nothing listens on. */
const freePort = () => new Promise(resolve => {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

/** A connection to a host on loopback, whose TLS the stand-in never finishes. */
const toHost = port => [
  'import http.client',
  `c = http.client.HTTPSConnection("127.0.0.1", ${port})`,
  'try:',
  '    c.request("GET", "/")',
  'except Exception:',
  '    pass',
].join('\n');

test('a stdlib HTTPSConnection tunnels through the exit, and tunnels again after a close', async () => {
  const exit = await standIn();
  try {
    // Two rounds on one connection: the second starts after a close, so it must open a tunnel of its own as well.
    const { stdout, stderr } = await python([
      'import http.client',
      'c = http.client.HTTPSConnection("standin.exit.test")',
      'for _ in range(2):',
      '    try:',
      '        c.request("GET", "/")',
      '        c.getresponse()',
      '    except Exception as error:',
      '        print(type(error).__name__)',
      '    c.close()',
    ].join('\n'), environment(`http://127.0.0.1:${exit.port}`, 'localhost,::1'));
    assert.deepEqual(tunnels(exit.heads), ['CONNECT standin.exit.test:443', 'CONNECT standin.exit.test:443'], `the exit was sent ${stdout}${stderr}`);
    assert.equal(exit.hellos.length, 2);
    for (const hello of exit.hellos) assert.ok(clientHello(hello), `the tunnel carried ${hello}`);
    // The name never had to resolve here: the connection reached the tunnel and stopped at the TLS the stand-in does not finish.
    assert.doesNotMatch(`${stdout}${stderr}`, /gaierror|Name or service not known/);
  } finally { await exit.close(); }
});

test('a host NO_PROXY names is connected to directly, and the exit is not asked', async () => {
  const exit = await standIn(), host = await standIn({ exit: false });
  try {
    const { stderr } = await python(toHost(host.port), environment(`http://127.0.0.1:${exit.port}`, '127.0.0.1,localhost,::1'));
    assert.deepEqual(exit.heads, [], `the exit was asked anyway: ${stderr}`);
    assert.equal(host.hellos.length, 1, 'the host was connected to directly');
  } finally { await exit.close(); await host.close(); }
});

test('NO_PROXY is read with the port: a host:port entry bypasses, and one for another port does not', async () => {
  const exit = await standIn(), host = await standIn({ exit: false });
  try {
    const direct = await python(toHost(host.port), environment(`http://127.0.0.1:${exit.port}`, `127.0.0.1:${host.port}`));
    assert.deepEqual(exit.heads, [], `the exit was asked anyway: ${direct.stderr}`);
    assert.equal(host.hellos.length, 1, 'the host:port the entry names was connected to directly');
    const proxied = await python(toHost(host.port), environment(`http://127.0.0.1:${exit.port}`, `127.0.0.1:${host.port + 1}`));
    assert.deepEqual(tunnels(exit.heads), [`CONNECT 127.0.0.1:${host.port}`], `the exit was sent ${proxied.stderr}`);
    assert.equal(host.hellos.length, 1, 'a port the entry does not name still reaches the exit');
  } finally { await exit.close(); await host.close(); }
});

test('a tunnel this module opened is cleared once the connection would be made directly', async () => {
  const exit = await standIn(), closed = await freePort();
  try {
    // The first request tunnels; after a close the process adds the host to NO_PROXY, so the next one must go direct —
    // and carry no tunnel of the image's, which would send CONNECT to the origin over that direct socket.
    const { stdout } = await python([
      'import http.client, os',
      `c = http.client.HTTPSConnection("127.0.0.1", ${closed})`,
      'try:',
      '    c.request("GET", "/")',
      'except Exception:',
      '    pass',
      'c.close()',
      'os.environ["NO_PROXY"] = os.environ["no_proxy"] = "127.0.0.1"',
      'try:',
      '    c.request("GET", "/")',
      'except Exception:',
      '    pass',
      'print("tunnel", c._tunnel_host)',
    ].join('\n'), environment(`http://127.0.0.1:${exit.port}`, 'localhost,::1'));
    assert.deepEqual(tunnels(exit.heads), [`CONNECT 127.0.0.1:${closed}`], `the exit was sent ${stdout}`);
    assert.match(stdout, /^tunnel None$/m);
  } finally { await exit.close(); }
});

test('a connection that already set its tunnel, as urllib does, is not sent through the exit twice', async () => {
  const exit = await standIn();
  try {
    const { stderr } = await python([
      'import ssl, urllib.request',
      'try:',
      '    urllib.request.urlopen("https://standin.exit.test/", context=ssl._create_unverified_context(), timeout=10)',
      'except Exception:',
      '    pass',
    ].join('\n'), environment(`http://127.0.0.1:${exit.port}`, 'localhost,::1'));
    assert.deepEqual(tunnels(exit.heads), ['CONNECT standin.exit.test:443'], `the exit was sent ${stderr}`);
    assert.equal(exit.hellos.length, 1);
  } finally { await exit.close(); }
});
