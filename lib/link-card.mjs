import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { htmlWords, siteName } from './html-words.mjs';

// A link card's words (#1489, spec #1460 B17): a page's title, one line and its site, read from the page's own head once
// its person agreed to load from that site (lib/embed-consent.ts). The browser cannot read another site's page, so the
// server reads it: only a public web address on its usual port, never an address inside the install's own network (a
// name that resolves there is refused at the moment of connecting, every redirect included), at most `maxBytes` of an
// HTML page, within `timeoutMs`. Nothing is kept: the card asks again each time it is drawn.

const maxBytes=256*1024;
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

/** @typedef {{status:number,location:string|null,type:string,body:string}} Page */
// One GET of a page, through the guarded resolver; its body read up to the limit.
/** @param {URL} url @param {{lookup?:typeof dnsLookup,deadline?:number}} [options] @returns {Promise<Page>} */
function getPage(url,{lookup=dnsLookup,deadline=Date.now()+timeoutMs}={}) {
 return new Promise((resolve,reject)=>{
  const client=url.protocol==='https:'?https:http;
  const request=client.get(url,{lookup:guardedLookup(lookup),timeout:timeoutMs,headers:{'User-Agent':'gtmworks-link-card','Accept':'text/html,application/xhtml+xml','Accept-Language':'en,ar;q=0.8'}},response=>{
   const status=response.statusCode??0, type=String(response.headers['content-type']??'');
   const location=typeof response.headers.location==='string'?response.headers.location:null;
   if(status>=300&&status<400||!/html/i.test(type)) { response.resume(); resolve({status,location,type,body:''}); return; }
   /** @type {Buffer[]} */ const chunks=[]; let size=0;
   response.on('data',(/** @type {Buffer} */chunk)=>{
    chunks.push(chunk); size+=chunk.length;
    if(size>=maxBytes) response.destroy();
   });
   const end=()=>resolve({status,location,type,body:Buffer.concat(chunks).subarray(0,maxBytes).toString('utf8')});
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

/** @typedef {{title:string,description:string,site:string,image:string|null}} LinkCard */
// A page's card from its head: Open Graph's title, description, site and picture first, then its <title> and its
// description. The picture is kept only when it is on the page's own site, the one the person agreed to load from.
/** @param {string} html @param {URL} at @returns {LinkCard} */
export function cardOf(html,at) {
 const head=html.slice(0,maxBytes).split(/<\/head>/i)[0];
 /** @type {Record<string,string>} */ const meta={};
 for(const tag of head.matchAll(/<meta\b[^>]*>/gi)) {
  const attrs=Object.fromEntries([...tag[0].matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map(found=>[found[1].toLowerCase(),found[2]??found[3]??found[4]??'']));
  const name=(attrs.property||attrs.name||'').toLowerCase();
  if(name&&attrs.content!==undefined&&!(name in meta)) meta[name]=attrs.content;
 }
 const title=words(meta['og:title']||meta['twitter:title']||(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1]??''));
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
 let url=readableAddress(href);
 const site=url?siteName(url.hostname):'';
 const deadline=Date.now()+timeoutMs;
 for(let hop=0;url&&hop<=maxRedirects;hop++) {
  const page=await getPage(url,{...options,deadline}).catch(()=>null);
  if(!page) return null;
  if(page.status>=300&&page.status<400&&page.location) {
   url=readableAddress(new URL(page.location,url).href);
   const next=url?siteName(url.hostname):'';
   if(next!==site&&!next.endsWith(`.${site}`)) return null;
   continue;
  }
  if(page.status!==200||!page.body) return null;
  return cardOf(page.body,url);
 }
 return null;
}
