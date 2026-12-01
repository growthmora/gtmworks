import { lookup as dnsLookup } from 'node:dns/promises';

// The address a request came from, which a caller cannot choose (#803). The web server (scripts/web-server.mjs) writes
// each request's own connection address under PEER_HEADER, over anything a client sent there. A forwarding header is
// believed only when that connection is the install's gateway (scripts/install-nginx.conf), which writes X-Real-IP from
// the visitor's address and never passes a client's own value on; from any other peer (a process on an Engine's network,
// which the app joins) the connection's address is the sender, whatever headers it names.
export const PEER_HEADER = 'x-gtmworks-peer';

// An IPv4 address as a dual-stack socket reports it ("::ffff:172.18.0.6") is the same address as the gateway's lookup.
const plain = address => String(address || '').trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');

export function clientAddress({ peer, headers, gateway = [] }) {
  const connection = plain(peer);
  if (!connection) return 'unknown';
  if (!gateway.map(plain).includes(connection)) return connection;
  return plain(headers.get('x-real-ip')) || connection;
}

// Run by the web server for every request before Next.js sees it.
export function markPeer(request) {
  request.headers[PEER_HEADER] = plain(request.socket?.remoteAddress);
}

// The gateway's addresses, looked up by its name on the install network (GTMWORKS_GATEWAY in docker-compose.install.yml)
// and kept a few seconds, so a flood of reports does not ask DNS once each; a gateway that restarts with a new address is
// believed again within that time. A lookup that fails is not kept, and believes nobody meanwhile. No name (a development
// server): nobody's forwarding header is believed. The app also joins every Engine's network, where the name resolves to
// nothing: no container there is named or aliased `gateway`, and an Engine cannot start one (no Docker socket, #381).
const gatewayLookups = new Map();
const lookupAll = async host => (await dnsLookup(host, { all: true })).map(entry => entry.address);
function gatewayAddresses(host, lookup, clock) {
  if (!host) return Promise.resolve([]);
  const kept = gatewayLookups.get(host);
  if (kept && kept.lookup === lookup && clock() - kept.at < 5000) return kept.addresses;
  const addresses = lookup(host).catch(() => { gatewayLookups.delete(host); return []; });
  gatewayLookups.set(host, { at: clock(), lookup, addresses });
  return addresses;
}

export async function senderAddress(headers, { gateway = process.env.GTMWORKS_GATEWAY, lookup = lookupAll, clock = Date.now } = {}) {
  return clientAddress({ peer: headers.get(PEER_HEADER), headers, gateway: await gatewayAddresses(gateway, lookup, clock) });
}
