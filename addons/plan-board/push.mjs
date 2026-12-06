import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// The browser's own push (#1377, spec #1365 story 89): a notification sent to a browser its person allowed to show the
// Plan board's notifications on their desktop or phone. The browser's push service gave it an address (Web Push,
// RFC 8030); a message to it is encrypted to the browser's keys (RFC 8291, aes128gcm) and signed with the install's own
// key (VAPID, RFC 8292), so the push service takes it from this install alone. The key is drawn from the install's gate
// key, so it is the same every time the Add-on starts and is never stored or shown: the page reads only its public half.
// Written here with Node's own crypto, as the Add-on's image has nothing beyond Node.

/** Base64url, as Web Push writes keys and the token. @param {Buffer|string} bytes */
const b64=bytes=>Buffer.from(bytes).toString('base64url');

/**
 * The install's push key pair, drawn from its gate key: the public half as the browser takes it (an uncompressed P-256
 * point, base64url) and the private half to sign with. @param {string} gateKey 64 hexadecimal characters
 */
/**
 * @param {string} gateKey
 * @param {string} [origin] the install's own address (APP_ORIGIN), named to push services as whom to ask about its
 * messages when it is on https; RFC 8292 leaves it out otherwise.
 */
export function pushKeys(gateKey,origin) {
 const d=Buffer.from(hkdfSync('sha256',Buffer.from(gateKey,'hex'),Buffer.alloc(0),'gtmworks plan board web push',32));
 const ecdh=createECDH('prime256v1');
 ecdh.setPrivateKey(d);
 const point=ecdh.getPublicKey();
 const privateKey=createPrivateKey({key:{kty:'EC',crv:'P-256',d:b64(d),x:b64(point.subarray(1,33)),y:b64(point.subarray(33))},format:'jwk'});
 let contact;
 try { const url=origin?new URL(origin):null; if(url?.protocol==='https:') contact=url.origin; } catch { contact=undefined; }
 return {publicKey:b64(point),privateKey,contact};
}

/**
 * Whether a browser's push address is one to send to: a push service's, on the web (https, a named host that is not
 * this machine or a name of the local network), so a person cannot make the Add-on post to the install's own network.
 * @param {unknown} endpoint
 */
export function pushAddress(endpoint) {
 if(typeof endpoint!=='string'||endpoint.length>2048) return null;
 let url;
 try { url=new URL(endpoint); } catch { return null; }
 const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase();
 if(url.protocol!=='https:'||url.username||url.password||url.port||isIP(host)||!host.includes('.')
  ||/(^|\.)(localhost|local|internal|lan|home|corp|intranet|localdomain)$/.test(host)) return null;
 return url.href;
}
// What a push service's host must not resolve to: the install's own machine and the networks around it, so a browser's
// address cannot have the Add-on post into them (RFC 6890's special-purpose ranges a push service is never on).
const inside=new BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],
 ['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',3]]) inside.addSubnet(address,prefix,'ipv4');
for(const [address,prefix] of [['::',127],['fc00::',7],['fe80::',10],['ff00::',8],['64:ff9b::',96]]) inside.addSubnet(address,prefix,'ipv6');
/** An IPv6 address that carries an IPv4 one (::ffff:a.b.c.d), as that IPv4 address. @param {string} address */
const carried=address=>/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
/**
 * Whether a push address's host is on the public internet: every address it resolves to now is outside the install's
 * own networks. Checked before each message is sent, as a host may resolve elsewhere later.
 * @param {string} endpoint @param {(host:string)=>Promise<Array<{address:string,family:number}>>} [resolve]
 */
export async function publicHost(endpoint,resolve=host=>lookup(host,{all:true,verbatim:true})) {
 try {
  const addresses=await resolve(new URL(endpoint).hostname);
  return addresses.length>0&&addresses.every(({address,family})=>{
   const four=family===6?carried(address):address;
   return four?!inside.check(four,'ipv4'):!inside.check(address,'ipv6');
  });
 } catch { return false; }
}
/** A browser's keys as it gave them: its P-256 public key and its 16-byte auth secret, base64url. @param {unknown} p256dh @param {unknown} auth */
export function browserKeys(p256dh,auth) {
 if(typeof p256dh!=='string'||typeof auth!=='string'||!/^[A-Za-z0-9_-]+$/.test(p256dh)||!/^[A-Za-z0-9_-]+$/.test(auth)) return null;
 const point=Buffer.from(p256dh,'base64url'), secret=Buffer.from(auth,'base64url');
 if(point.length!==65||point[0]!==4||secret.length!==16) return null;
 return {p256dh:b64(point),auth:b64(secret)};
}

/**
 * A message's body encrypted to a browser's keys (RFC 8291): one record of aes128gcm (RFC 8188), with the sender's
 * one-time public key in its header. The one-time key and the salt are new for each message; RFC 8291's own example
 * names its own (`sender`). @param {string} text @param {{p256dh:string,auth:string}} keys
 * @param {{privateKey?:string,salt?:string}} [sender] base64url
 */
export function encrypted(text,keys,sender={}) {
 const browser=Buffer.from(keys.p256dh,'base64url'), secret=Buffer.from(keys.auth,'base64url');
 const ecdh=createECDH('prime256v1');
 if(sender.privateKey) ecdh.setPrivateKey(Buffer.from(sender.privateKey,'base64url')); else ecdh.generateKeys();
 const ours=ecdh.getPublicKey();
 const shared=ecdh.computeSecret(browser);
 const ikm=Buffer.from(hkdfSync('sha256',shared,secret,Buffer.concat([Buffer.from('WebPush: info\0'),browser,ours]),32));
 const salt=sender.salt?Buffer.from(sender.salt,'base64url'):randomBytes(16);
 const cek=Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16));
 const nonce=Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12));
 const cipher=createCipheriv('aes-128-gcm',cek,nonce);
 // The last record's padding delimiter is 2.
 const body=Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text,'utf8'),Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);
 const head=Buffer.alloc(21);
 salt.copy(head,0);
 head.writeUInt32BE(4096,16);
 head[20]=ours.length;
 return Buffer.concat([head,ours,body]);
}

/**
 * The request that sends one message to a browser's push address: its body encrypted to the browser, signed for the
 * push service's origin, kept a day while the browser is away. @param {string} endpoint
 * @param {{p256dh:string,auth:string}} keys @param {string} text @param {ReturnType<typeof pushKeys>} install
 */
export function pushRequest(endpoint,keys,text,install) {
 const header=b64(JSON.stringify({typ:'JWT',alg:'ES256'}));
 // Who to ask about this install's messages, as the push services require: gtmworks itself, never a person's address.
 const claims=b64(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+12*3600,...(install.contact?{sub:install.contact}:{})}));
 const signature=b64(sign('sha256',Buffer.from(`${header}.${claims}`),{key:install.privateKey,dsaEncoding:'ieee-p1363'}));
 return {method:'POST',headers:{TTL:'86400',Urgency:'normal','Content-Type':'application/octet-stream','Content-Encoding':'aes128gcm',
  Authorization:`vapid t=${header}.${claims}.${signature}, k=${install.publicKey}`},body:encrypted(text,keys)};
}
