import { connect } from 'node:net';
import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';

// The Plan board Add-on's way to gtmworks's database (#1368, spec #1365): PostgreSQL's own frontend/backend protocol
// (version 3, https://www.postgresql.org/docs/current/protocol.html), written here so the Add-on's image keeps nothing
// beyond Node, as its socket does (server.mjs). It speaks what the Add-on needs and no more: a password sign-in
// (SCRAM-SHA-256, as gtmworks's database asks, or MD5 or a clear password), one statement at a time with its values sent
// apart from its text (the extended query protocol, so a value is never read as SQL), and a whole script for a migration
// (the simple query protocol). Values come back as text and are read by their type: numbers, booleans, JSON and times.
// No TLS: the Add-on and the database talk on the install's own network, as gtmworks's app and its database do.

/** A row as read: each column by its name. @typedef {Record<string,any>} Row */
/** What the database said when a statement failed, with its SQLSTATE code. */
export class DatabaseError extends Error {
 /** @param {Record<string,string>} fields */
 constructor(fields) { super(fields.M||'database error'); this.code=fields.C||''; this.detail=fields.D; this.constraint=fields.n; }
}

/** @param {number} code @param {Buffer} [body] */
const message=(code,body=Buffer.alloc(0))=>{ const head=Buffer.alloc(5); head[0]=code; head.writeInt32BE(body.length+4,1); return Buffer.concat([head,body]); };
const cstring=(/** @type {string} */ text)=>Buffer.concat([Buffer.from(text,'utf8'),Buffer.from([0])]);
const int16=(/** @type {number} */ n)=>{ const b=Buffer.alloc(2); b.writeInt16BE(n); return b; };
const int32=(/** @type {number} */ n)=>{ const b=Buffer.alloc(4); b.writeInt32BE(n); return b; };

// How a value of each type is read back (pg_type oids): the rest stay text (text, uuid, names).
/** @type {Record<number,(text:string)=>any>} */
const readers={
 16:text=>text==='t',
 20:text=>Number(text), 21:Number, 23:Number, 26:Number, 700:Number, 701:Number, 1700:Number,
 114:text=>JSON.parse(text), 3802:text=>JSON.parse(text),
 1184:text=>new Date(text.replace(' ','T').replace(/([+-]\d\d)$/,'$1:00')).toISOString(),
};
/** A value as text for the database, or null for SQL's null. @param {unknown} value */
function asText(value) {
 if(value===null||value===undefined) return null;
 if(value instanceof Date) return value.toISOString();
 if(typeof value==='object') return JSON.stringify(value);
 return String(value);
}

/**
 * One connection to the database, signed in. Its statements run one after another, in the order asked. A database that
 * accepts the connection and then says nothing does not hold it: the connection and its sign-in have `signInWithin`
 * milliseconds, then it is closed and refused, so the Add-on's start tries again.
 * @param {string} address postgres://user:password@host:port/database @param {{signInWithin?:number}} [options]
 */
export async function openConnection(address,{signInWithin=10000}={}) {
 const url=new URL(address);
 const user=decodeURIComponent(url.username), password=decodeURIComponent(url.password);
 const database=decodeURIComponent(url.pathname.slice(1))||user;
 const socket=connect({host:url.hostname,port:Number(url.port)||5432});
 socket.setNoDelay(true);
 let held=Buffer.alloc(0);
 /** @type {Array<(code:number,body:Buffer)=>void>} */
 const listeners=[];
 /** @type {Error|null} */
 let broken=null;
 /** @type {Array<(error:Error)=>void>} */
 const onBreak=[];
 const breakWith=(/** @type {Error} */ error)=>{ if(broken) return; broken=error; for(const fail of onBreak.splice(0)) fail(error); socket.destroy(); };
 socket.on('error',breakWith);
 socket.on('close',()=>breakWith(new Error('the database closed the connection')));
 socket.on('data',chunk=>{
  held=held.length?Buffer.concat([held,chunk]):chunk;
  while(held.length>=5) {
   const length=held.readInt32BE(1);
   if(held.length<1+length) break;
   const code=held[0], body=held.subarray(5,1+length);
   held=held.subarray(1+length);
   listeners[0]?.(code,body);
  }
  if(held.length) held=Buffer.from(held);
 });
 const deadline=setTimeout(()=>breakWith(new Error('the database did not sign the Add-on in in time')),signInWithin);
 deadline.unref();
 await new Promise((resolve,reject)=>{ onBreak.push(reject); socket.once('connect',()=>{ onBreak.splice(onBreak.indexOf(reject),1); resolve(undefined); }); });

 /**
  * Waits for the database's messages until `take` says it has what it wanted; an ErrorResponse is kept and thrown once
  * the database says it is ready again ('Z'), so the connection stays usable after a failed statement.
  * @template T @param {(code:number,body:Buffer)=>T|undefined} take @param {{untilReady?:boolean}} [how]
  * @returns {Promise<T>}
  */
 const receive=(take,{untilReady=true}={})=>new Promise((resolve,reject)=>{
  if(broken) return reject(broken);
  /** @type {DatabaseError|null} */
  let failed=null;
  /** @type {T|undefined} */
  let got;
  const done=(/** @type {()=>void} */ settle)=>{ listeners.shift(); onBreak.splice(onBreak.indexOf(reject),1); settle(); };
  onBreak.push(reject);
  listeners.unshift((code,body)=>{
   if(code===0x45) { failed=new DatabaseError(fields(body)); if(!untilReady) done(()=>reject(failed)); return; }
   if(code===0x4e||code===0x53||code===0x4b||code===0x41) return; // notice, parameter, key data, notification
   if(code===0x5a&&untilReady) { done(()=>failed?reject(failed):resolve(/** @type {T} */(got))); return; }
   const result=take(code,body);
   if(result!==undefined) { got=result; if(!untilReady) done(()=>resolve(result)); }
  });
 });

 // Sign in: the startup message, then whichever password exchange the database asks for.
 const params=Buffer.concat([int32(196608),cstring('user'),cstring(user),cstring('database'),cstring(database),
  cstring('client_encoding'),cstring('UTF8'),cstring('application_name'),cstring('gtmworks-plan-board'),Buffer.from([0])]);
 socket.write(Buffer.concat([int32(params.length+4),params]));
 let nonce='', firstBare='', serverSignature=Buffer.alloc(0);
 await new Promise((resolve,reject)=>{
  onBreak.push(reject);
  listeners.unshift((code,body)=>{
   if(code===0x45) { listeners.shift(); reject(new DatabaseError(fields(body))); return; }
   if(code===0x5a) { listeners.shift(); onBreak.splice(onBreak.indexOf(reject),1); resolve(undefined); return; }
   if(code!==0x52) return;
   const kind=body.readInt32BE(0);
   try {
    if(kind===0) return;
    if(kind===3) socket.write(message(0x70,cstring(password)));
    else if(kind===5) {
     const md5=(/** @type {Buffer|string} */ data)=>createHash('md5').update(data).digest('hex');
     socket.write(message(0x70,cstring(`md5${md5(Buffer.concat([Buffer.from(md5(password+user)),body.subarray(4,8)]))}`)));
    } else if(kind===10) {
     if(!body.subarray(4).toString('utf8').split('\0').includes('SCRAM-SHA-256')) throw new Error('the database offers no SCRAM-SHA-256 sign-in');
     nonce=randomBytes(18).toString('base64');
     firstBare=`n=*,r=${nonce}`;
     const first=Buffer.from(`n,,${firstBare}`);
     socket.write(message(0x70,Buffer.concat([cstring('SCRAM-SHA-256'),int32(first.length),first])));
    } else if(kind===11) {
     const serverFirst=body.subarray(4).toString('utf8');
     const said=Object.fromEntries(serverFirst.split(',').map(part=>[part[0],part.slice(2)]));
     if(!said.r?.startsWith(nonce)) throw new Error('the database answered another sign-in');
     const salted=pbkdf2Sync(password,Buffer.from(said.s,'base64'),Number(said.i),32,'sha256');
     const hmac=(/** @type {Buffer} */ keyed,/** @type {string} */ text)=>createHmac('sha256',keyed).update(text).digest();
     const clientKey=hmac(salted,'Client Key');
     const withoutProof=`c=biws,r=${said.r}`;
     const authMessage=`${firstBare},${serverFirst},${withoutProof}`;
     const signature=hmac(createHash('sha256').update(clientKey).digest(),authMessage);
     const proof=Buffer.from(clientKey.map((byte,index)=>byte^signature[index]));
     serverSignature=hmac(hmac(salted,'Server Key'),authMessage);
     socket.write(message(0x70,Buffer.from(`${withoutProof},p=${proof.toString('base64')}`)));
    } else if(kind===12) {
     const verifier=Buffer.from(body.subarray(4).toString('utf8').replace(/^v=/,'').split(',')[0],'base64');
     if(verifier.length!==serverSignature.length||!timingSafeEqual(verifier,serverSignature)) throw new Error('the database did not prove it knows the password');
    } else throw new Error(`the database asks for a sign-in this Add-on does not speak (${kind})`);
   } catch(error) { listeners.shift(); reject(error); breakWith(/** @type {Error} */(error)); }
  });
 }).finally(()=>clearTimeout(deadline));

 let queue=Promise.resolve();
 /** @template T @param {()=>Promise<T>} work @returns {Promise<T>} */
 const inTurn=work=>{ const run=queue.then(work,work); queue=run.then(()=>{},()=>{}); return run; };

 return {
  get broken() { return broken!==null; },
  /**
   * One statement with its values, and the rows it returns. @param {string} text @param {unknown[]} [values]
   * @returns {Promise<Row[]>}
   */
  query:(text,values=[])=>inTurn(async()=>{
   const texts=values.map(asText);
   const bind=Buffer.concat([cstring(''),cstring(''),int16(0),int16(texts.length),
    ...texts.flatMap(value=>value===null?[int32(-1)]:[int32(Buffer.byteLength(value)),Buffer.from(value,'utf8')]),int16(0)]);
   socket.write(Buffer.concat([message(0x50,Buffer.concat([cstring(''),cstring(text),int16(0)])),message(0x42,bind),
    message(0x44,Buffer.concat([Buffer.from('P'),cstring('')])),message(0x45,Buffer.concat([cstring(''),int32(0)])),message(0x53)]));
   /** @type {{name:string,type:number}[]} */
   let columns=[];
   /** @type {Row[]} */
   const rows=[];
   await receive((code,body)=>{
    if(code===0x54) columns=rowDescription(body);
    else if(code===0x44) rows.push(dataRow(body,columns));
    else if(code===0x43) return true;
    return undefined;
   });
   return rows;
  }),
  /** A whole script, several statements, with no values: a migration. @param {string} text */
  script:text=>inTurn(async()=>{
   socket.write(message(0x51,cstring(text)));
   await receive(()=>undefined);
  }),
  close() { if(!broken) socket.end(message(0x58)); breakWith(new Error('closed')); },
 };
}
/** @typedef {Awaited<ReturnType<typeof openConnection>>} Connection */

/** The fields of an ErrorResponse, by their one-letter codes. @param {Buffer} body */
function fields(body) {
 /** @type {Record<string,string>} */
 const read={};
 let at=0;
 while(at<body.length&&body[at]!==0) {
  const end=body.indexOf(0,at+1);
  read[String.fromCharCode(body[at])]=body.subarray(at+1,end).toString('utf8');
  at=end+1;
 }
 return read;
}
/** @param {Buffer} body */
function rowDescription(body) {
 const count=body.readInt16BE(0);
 const columns=[];
 let at=2;
 for(let index=0;index<count;index++) {
  const end=body.indexOf(0,at);
  const name=body.subarray(at,end).toString('utf8');
  at=end+1;
  columns.push({name,type:body.readInt32BE(at+6)});
  at+=18;
 }
 return columns;
}
/** @param {Buffer} body @param {{name:string,type:number}[]} columns */
function dataRow(body,columns) {
 /** @type {Row} */
 const row={};
 let at=2;
 for(const column of columns) {
  const length=body.readInt32BE(at);
  at+=4;
  if(length<0) { row[column.name]=null; continue; }
  const text=body.subarray(at,at+length).toString('utf8');
  at+=length;
  row[column.name]=(readers[column.type]??(value=>value))(text);
 }
 return row;
}

/**
 * A few connections shared by the Add-on's requests. `query` takes any free one; `transaction` keeps one for the work
 * given, between BEGIN and COMMIT, and rolls it back when the work throws. A broken connection is dropped, and the next
 * ask opens a new one.
 * @param {string} address @param {{size?:number}} [options]
 */
export function connectionPool(address,{size=4}={}) {
 /** @type {Connection[]} */
 const idle=[];
 /** Who waits for a connection: given one when another is given back, or told why none could be opened. @type {Array<{resolve:(connection:Connection)=>void,reject:(error:unknown)=>void}>} */
 const waiting=[];
 let open=0;
 const take=async()=>{
  while(idle.length) { const connection=/** @type {Connection} */(idle.pop()); if(!connection.broken) return connection; open--; }
  if(open<size) {
   open++;
   try { return await openConnection(address); }
   catch(error) {
    // The room this attempt took goes to the next request waiting, which tries to open one itself, so nothing waits on a
    // connection that will never be given back.
    open--;
    const next=waiting.shift();
    if(next) take().then(next.resolve,next.reject);
    throw error;
   }
  }
  return new Promise((resolve,reject)=>waiting.push({resolve,reject}));
 };
 const give=(/** @type {Connection} */ connection)=>{
  const next=waiting.shift();
  if(connection.broken) { open--; if(next) take().then(next.resolve,next.reject); return; }
  if(next) next.resolve(connection); else idle.push(connection);
 };
 /** @template T @param {(connection:Connection)=>Promise<T>} work @returns {Promise<T>} */
 const using=async work=>{ const connection=await take(); try { return await work(connection); } finally { give(connection); } };
 return {
  /** @param {string} text @param {unknown[]} [values] */
  query:(text,values)=>using(connection=>connection.query(text,values)),
  /** @template T @param {(connection:Connection)=>Promise<T>} work @returns {Promise<T>} */
  transaction:work=>using(async connection=>{
   await connection.query('begin');
   try { const result=await work(connection); await connection.query('commit'); return result; }
   catch(error) { if(!connection.broken) await connection.query('rollback').catch(()=>{}); throw error; }
  }),
  using,
  close() { for(const connection of idle.splice(0)) connection.close(); },
 };
}
/** @typedef {ReturnType<typeof connectionPool>} Pool */
