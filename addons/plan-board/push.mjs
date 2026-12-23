import { createCipheriv, createECDH, createHmac, createPrivateKey, hkdfSync, randomBytes, sign, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

// The browser's own push (#1377, spec #1365 story 89): a notification sent to a browser its person allowed to show the
// Plan board's notifications on their desktop or phone. The browser's push service gave it an address (Web Push,
// RFC 8030); a message to it is encrypted to the browser's keys (RFC 8291, aes128gcm) and signed with the install's own
// key (VAPID, RFC 8292), so the push service takes it from this install alone. The key is drawn from the install's gate
// key, so it is the same every time the Add-on starts and is never stored or shown: the page reads only its public half.
// Written here with Node's own crypto, as the Add-on's image has nothing beyond Node. gtmworks reads it too: its gate
// gives a browser the key (lib/push-devices.mjs), and its worker sends an alert (lib/company-alert-push.mjs, #4439).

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
 // A push's mark (#1799): the install's HMAC of the Company, the person the push is for, the browser's push address and
 // when that browser was given to them (`made`, the row's made_at in microseconds), under its own key drawn from the
 // gate key. Only a push carries it, so naming another person's browser to forget (store/notifications.mjs unsubscribe)
 // is the browser that push reached, never someone who knows its address alone, and only that registration of it.
 const markKey=Buffer.from(hkdfSync('sha256',Buffer.from(gateKey,'hex'),Buffer.alloc(0),'gtmworks plan board push mark',32));
 /** @param {string} company @param {string} person @param {string} endpoint @param {string} made */
 const mark=(company,person,endpoint,made)=>createHmac('sha256',markKey).update(`${company.toLowerCase()} ${person.toLowerCase()} ${made} ${endpoint}`).digest('base64url');
 /**
  * Whether `given` is the mark of that push. @param {string} company @param {string} person @param {string} endpoint
  * @param {string} made @param {unknown} given
  */
 const marked=(company,person,endpoint,made,given)=>{
  if(typeof given!=='string') return false;
  const want=Buffer.from(mark(company,person,endpoint,made)), got=Buffer.from(given);
  return want.length===got.length&&timingSafeEqual(want,got);
 };
 return {publicKey:b64(point),privateKey,contact,mark,marked};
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
/** @typedef {(host:string)=>Promise<Array<{address:string,family:number}>>} Resolve */
/** @type {Resolve} */
const resolved=host=>lookup(host,{all:true,verbatim:true});
/**
 * The addresses a host resolves to now, when every one is outside the install's own networks; null when any is inside,
 * or it resolves to none. @param {string} host @param {Resolve} resolve
 */
async function publicAddresses(host,resolve) {
 const addresses=await resolve(host.replace(/^\[|\]$/g,''));
 return addresses.length>0&&addresses.every(({address,family})=>{
  const four=family===6?carried(address):address;
  return four?!inside.check(four,'ipv4'):!inside.check(address,'ipv6');
 })?addresses:null;
}
/** Whether a push address's host is on the public internet now. @param {string} endpoint @param {Resolve} [resolve] */
export async function publicHost(endpoint,resolve=resolved) {
 try { return Boolean(await publicAddresses(new URL(endpoint).hostname,resolve)); } catch { return false; }
}
/**
 * A message sent to a push service (pushRequest): over https, connecting only to an address its host resolves to on the
 * public internet. The check is the connection's own lookup, so the address checked is the one connected to, and the
 * certificate is still checked against the host's name. A redirect is not followed. Answers the push service's status.
 * @param {string} url @param {{method:string,headers:Record<string,string>,body:Buffer,signal?:AbortSignal}} message
 * @param {Resolve} [resolve] @returns {Promise<{status:number}>}
 */
export function pushSend(url,{method,headers,body,signal},resolve=resolved) {
 return new Promise((done,failed)=>{
  const sent=request(url,{method,headers:{...headers,'Content-Length':String(body.length)},signal,
   lookup:(host,options,callback)=>{
    publicAddresses(host,resolve).then(addresses=>{
     if(!addresses) return callback(Object.assign(new Error(`${host} is not on the public internet`),{code:'ENOTPUBLIC'}),'',0);
     if(options.all) return callback(null,/** @type {any} */(addresses));
     callback(null,addresses[0].address,addresses[0].family);
    },error=>callback(error,'',0));
   }},
   answer=>{ answer.resume(); answer.on('end',()=>done({status:answer.statusCode??0})); answer.on('error',failed); });
  sent.on('error',failed);
  sent.end(body);
 });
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

/** The largest message one push record holds: a body of 4096 octets (RFC 8291 §4, rs 4096) less its header and tag. */
export const largestMessage=3993;
/**
 * The message as it is sent, within one push record: the text cut first, then the board's name, then without the
 * subscription and its mark (the worker then forgets nothing), so a long push address or name never makes it too large.
 * @param {Record<string,unknown>&{title:string,body:string}} message
 */
export function fittedMessage(message) {
 const size=(/** @type {Record<string,unknown>} */ one)=>Buffer.byteLength(JSON.stringify(one));
 const cut=(/** @type {string} */ text,/** @type {number} */ over)=>{ const chars=[...text]; let length=chars.length; while(length>0&&Buffer.byteLength(chars.slice(0,length).join(''))>Buffer.byteLength(text)-over) length--; return chars.slice(0,length).join(''); };
 let fitted={...message};
 for(const field of /** @type {const} */(['body','title'])) {
  const over=size(fitted)-largestMessage;
  if(over>0) fitted={...fitted,[field]:cut(fitted[field],over)};
 }
 if(size(fitted)>largestMessage) { const {endpoint:_e,made:_m,mark:_k,...kept}=fitted; fitted=kept; }
 return JSON.stringify(fitted);
}

/**
 * The request that sends one message to a browser's push address: its body encrypted to the browser, signed for the
 * push service's origin, kept a day while the browser is away. A `high` urgency reaches a phone that is asleep now, not
 * when it next wakes (RFC 8030 §5.3): an alert's (#4439). @param {string} endpoint
 * @param {{p256dh:string,auth:string}} keys @param {string} text @param {ReturnType<typeof pushKeys>} install
 * @param {{urgency?:'normal'|'high'}} [how]
 */
export function pushRequest(endpoint,keys,text,install,{urgency='normal'}={}) {
 const header=b64(JSON.stringify({typ:'JWT',alg:'ES256'}));
 // Who to ask about this install's messages, as the push services require: gtmworks itself, never a person's address.
 const claims=b64(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+12*3600,...(install.contact?{sub:install.contact}:{})}));
 const signature=b64(sign('sha256',Buffer.from(`${header}.${claims}`),{key:install.privateKey,dsaEncoding:'ieee-p1363'}));
 return {method:'POST',headers:{TTL:'86400',Urgency:urgency,'Content-Type':'application/octet-stream','Content-Encoding':'aes128gcm',
  Authorization:`vapid t=${header}.${claims}.${signature}, k=${install.publicKey}`},body:encrypted(text,keys)};
}
