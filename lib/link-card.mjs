import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { htmlWords, siteName } from './html-words.mjs';

// A link card's words (#1489, spec #1460 B17): a page's title, one line and its site, read from the page's own head once
// its person agreed to load from that site (lib/embed-consent.ts). The browser cannot read another site's page, so the
// server reads it: only a public web address on its usual port, never an address inside the install's own network (a
// name that resolves there is refused at the moment of connecting, every redirect included), at most `maxBytes` of an
// HTML page, within `timeoutMs`. Its picture is read the same way, from the same site, and handed to the browser as the
// picture itself, so the browser asks no other site for anything. Nothing is kept: the card asks again each time it is drawn.

const maxBytes=256*1024;
const maxPictureBytes=512*1024;
const timeoutMs=5000;
const maxRedirects=3;

// Every address that is not on the public internet: this machine, the private and shared networks, link-local (a cloud's
// metadata service), documentation and benchmark ranges, multicast and reserved; IPv6's own, and IPv4 written inside IPv6.
const inside=new BlockList();
for(const [net,prefix] of /** @type {[string,number][]} */([
 ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],
 ['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4],
])) inside.addSubnet(net,prefix,'ipv4');
for(const [net,prefix] of /** @type {[string,number][]} */([
 ['::',96],['::ffff:0:0:0',96],['64:ff9b::',96],['64:ff9b:1::',48],['100::',64],['2001::',23],['2001:db8::',32],['2002::',16],
 ['fc00::',7],['fe80::',10],['fec0::',10],['ff00::',8],
])) inside.addSubnet(net,prefix,'ipv6');

/** Whether an IP address is on the public internet. @param {string} address */
export function publicAddress(address) {
 const family=isIP(address);
 if(!family) return false;
 const mapped=/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
 if(mapped) return publicAddress(mapped[1]);
 return !inside.check(address,family===4?'ipv4':'ipv6');
}

// The address a card may read: http or https on its usual port, a name or a public IP, no user or password.
/** @param {string} href @returns {URL|null} */
export function readableAddress(href) {
 let url;
 try { url=new URL(href); } catch { return null; }
 if(url.protocol!=='https:'&&url.protocol!=='http:') return null;
 if(url.username||url.password||url.port) return null;
 const host=url.hostname.replace(/^\[|\]$/g,'');
 if(!host||(isIP(host)&&!publicAddress(host))) return null;
 if(!isIP(host)&&(!host.includes('.')||/\.(?:local|localhost|internal|lan|home|corp|intranet)$/i.test(host)||host==='localhost')) return null;
 return url;
}

// The resolver the connection uses: it refuses a name that resolves to any address inside, so a name cannot point the
// server at its own network, nor change where it points between a check and the connection.
/** @param {typeof dnsLookup} resolve */
export const guardedLookup=resolve=>/** @type {typeof dnsLookup} */(/** @type {unknown} */((/** @type {string} */host,/** @type {any} */options,/** @type {Function} */done)=>{
 resolve(host,{...options,all:true},(error,addresses)=>{
  if(error) return done(error);
  const list=/** @type {import('node:dns').LookupAddress[]} */(/** @type {unknown} */(addresses));
  if(!list.length||list.some(one=>!publicAddress(one.address))) return done(Object.assign(new Error('Refused: not a public address'),{code:'EREFUSED'}));
  if(options?.all) return done(null,list);
  done(null,list[0].address,list[0].family);
 });
}));

/** @typedef {{status:number,location:string|null,type:string,body:Buffer}} Got */
/** @typedef {{accept:string,wanted:RegExp,limit:number}} Kind */
/** @type {Kind} */ const pageKind={accept:'text/html,application/xhtml+xml',wanted:/html/i,limit:maxBytes};
/** @type {Kind} */ const pictureKind={accept:'image/avif,image/webp,image/png,image/jpeg,image/gif',wanted:/^image\//i,limit:maxPictureBytes+1};
// One GET, through the guarded resolver; a body of the kind wanted read up to its limit, any other cut off unread.
/** @param {URL} url @param {Kind} kind @param {{lookup?:typeof dnsLookup,deadline?:number}} [options] @returns {Promise<Got>} */
function get(url,kind,{lookup=dnsLookup,deadline=Date.now()+timeoutMs}={}) {
 return new Promise((resolve,reject)=>{
  const client=url.protocol==='https:'?https:http;
  const request=client.get(url,{lookup:guardedLookup(lookup),timeout:timeoutMs,headers:{'User-Agent':'gtmworks-link-card','Accept':kind.accept,'Accept-Language':'en,ar;q=0.8'}},response=>{
   const status=response.statusCode??0, type=String(response.headers['content-type']??'');
   const location=typeof response.headers.location==='string'?response.headers.location:null;
   if(status>=300&&status<400||!kind.wanted.test(type)) { response.destroy(); resolve({status,location,type,body:Buffer.alloc(0)}); return; }
   /** @type {Buffer[]} */ const chunks=[]; let size=0;
   response.on('data',(/** @type {Buffer} */chunk)=>{
    chunks.push(chunk); size+=chunk.length;
    if(size>=kind.limit) response.destroy();
   });
   const end=()=>resolve({status,location,type,body:Buffer.concat(chunks).subarray(0,kind.limit)});
   response.on('end',end); response.on('close',end); response.on('error',end);
  });
  const timer=setTimeout(()=>request.destroy(new Error('Timed out')),Math.max(0,deadline-Date.now()));
  request.on('close',()=>clearTimeout(timer));
  request.on('timeout',()=>request.destroy(new Error('Timed out')));
  request.on('error',reject);
 });
}

const words=htmlWords;
const cut=(/** @type {string} */value,/** @type {number} */length)=>value.length>length?`${value.slice(0,length-1).trimEnd()}…`:value;

// The tags named `name` in a head, each as the text from its start to its first `>`, read in one pass: once a start has
// no `>` after it, no later one has either. A tag longer than any real one is passed over.
/** @param {string} head @param {string} name */
function* tags(head,name) {
 const start=new RegExp(`<${name}\\b`,'gi');
 for(let found=start.exec(head);found;found=start.exec(head)) {
  const end=head.indexOf('>',found.index);
  if(end<0) return;
  if(end-found.index<=4096) yield {tag:head.slice(found.index,end+1),after:end+1};
  start.lastIndex=end+1;
 }
}

/** @typedef {{title:string,description:string,site:string,image:string|null}} LinkCard */
// A page's card from its head: Open Graph's title, description, site and picture first, then its <title> and its
// description. The picture is kept only when it is on the page's own site, the one the person agreed to load from.
/** @param {string} html @param {URL} at @returns {LinkCard} */
export function cardOf(html,at) {
 const head=html.slice(0,maxBytes).split(/<\/head>/i)[0];
 /** @type {Record<string,string>} */ const meta={};
 for(const {tag} of tags(head,'meta')) {
  const attrs=Object.fromEntries([...tag.matchAll(/([a-z:-]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map(found=>[found[1].toLowerCase(),found[2]??found[3]??found[4]??'']));
  const name=(attrs.property||attrs.name||'').toLowerCase();
  if(name&&attrs.content!==undefined&&!(name in meta)) meta[name]=attrs.content;
 }
 const titled=tags(head,'title').next().value;
 const ownTitle=titled?head.slice(titled.after,titled.after+1000).split(/<\/title>/i)[0]:'';
 const title=words(meta['og:title']||meta['twitter:title']||ownTitle);
 const description=words(meta['og:description']||meta['twitter:description']||meta.description||'');
 const host=siteName(at.hostname);
 const site=words(meta['og:site_name']||'')||host;
 let image=null;
 try {
  const said=words(meta['og:image']||meta['twitter:image']||'');
  const picture=new URL(said||'about:blank',at);
  const pictureHost=siteName(picture.hostname);
  if(picture.protocol==='https:'&&(pictureHost===host||pictureHost.endsWith(`.${host}`))) image=picture.href;
 } catch { /* no picture */ }
 return {title:cut(title,200),description:cut(description,300),site:cut(site,80),image};
}

// The card of a web address, or null when it cannot be read: an address refused, a page that is not there or not HTML,
// a redirect to another site (the person agreed to this one alone) or too many, or no answer within `timeoutMs` for the
// whole card.
/** @param {string} href @param {{lookup?:typeof dnsLookup}} [options] @returns {Promise<LinkCard|null>} */
export async function readLinkCard(href,options={}) {
 const start=readableAddress(href);
 if(!start) return null;
 const site=siteName(start.hostname);
 const deadline=Date.now()+timeoutMs;
 const page=await follow(start,site,pageKind,{...options,deadline});
 if(!page) return null;
 const card=cardOf(page.got.body.toString('utf8'),page.url);
 const picture=card.image?await follow(readableAddress(card.image),site,pictureKind,{...options,deadline}):null;
 return {...card,image:picture?pictureAddress(picture.got):null};
}

// A GET that follows redirects within the site the person agreed to, at most `maxRedirects`: its answer of the kind
// wanted, or null for anything else.
/** @param {URL|null} url @param {string} site @param {Kind} kind @param {{lookup?:typeof dnsLookup,deadline:number}} options */
async function follow(url,site,kind,options) {
 for(let hop=0;url&&hop<=maxRedirects;hop++) {
  const got=await get(url,kind,options).catch(()=>null);
  if(!got) return null;
  if(got.status>=300&&got.status<400&&got.location) {
   url=nextHop(got.location,url,site);
   continue;
  }
  return got.status===200&&got.body.length?{url,got}:null;
 }
 return null;
}

// Where a redirect leads, when it may be followed: a readable address on the site the person agreed to. null for one
// that leads elsewhere or cannot be read as an address.
/** @param {string} location @param {URL} from @param {string} site @returns {URL|null} */
export function nextHop(location,from,site) {
 let href;
 try { href=new URL(location,from).href; } catch { return null; }
 const url=readableAddress(href);
 const next=url?siteName(url.hostname):'';
 return url&&(next===site||next.endsWith(`.${site}`))?url:null;
}

// A picture as the address the browser draws it from, holding the picture itself: a photo's kinds alone (never an SVG,
// which can hold more than a picture), up to `maxPictureBytes`. null for anything else.
/** @param {{type:string,body:Buffer}} got */
export function pictureAddress({type,body}) {
 const kind=/^\s*(image\/(?:avif|webp|png|jpeg|gif))\s*(?:;|$)/i.exec(type)?.[1]?.toLowerCase();
 if(!kind||!body.length||body.length>maxPictureBytes) return null;
 return `data:${kind};base64,${body.toString('base64')}`;
}
