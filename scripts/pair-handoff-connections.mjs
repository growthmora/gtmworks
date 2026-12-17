// The pair handoff proof's polls of a container's TCP connections (#3591), apart from the run so their boundary is tested
// (tests/pair-handoff-owners.test.mjs): what one read of /proc/net/tcp says, and each connection's life across the polls.
// A poll that failed proves nothing: it neither ends a life nor reads as no connection, and it is kept as missing
// coverage (`unread`), so a connection it may have hidden can never pass as closed.

/** A container's TCP connections from one read of its /proc/net/tcp and tcp6 (`out`, with the shell's exit `code`):
 * established and opening ones, with each end; or null when the read failed, or holds no table (no header line), so a
 * failed read is never taken for a container with no connections.
 * @param {{code:number,out:string}} read @returns {{local:{ip:string,port:number},remote:{ip:string,port:number},state:string}[]|null} */
export function tcpTable(read) {
 if(read.code!==0||!/^\s*sl\s+local_address\s+rem_address/m.test(read.out)) return null;
 const ipv4=(/** @type {string} */ hex)=>(hex.match(/../g)??[]).reverse().map(part=>parseInt(part,16)).join('.');
 const address=(/** @type {string} */ value)=>{
  const [ip,port]=value.split(':');
  const plain=ip.length===8?ipv4(ip):ip.startsWith('0000000000000000FFFF0000')?ipv4(ip.slice(24)):ip;
  return {ip:plain,port:parseInt(port,16)};
 };
 return read.out.split('\n').map(line=>line.trim().split(/\s+/)).filter(parts=>/^\d+:$/.test(parts[0]??'')&&['01','02'].includes(parts[3]))
  .map(parts=>({local:address(parts[1]),remote:address(parts[2]),state:parts[3]==='01'?'established':'opening'}));
}

/** @typedef {{at:number,kind:string,what:string,from:number,to:number,gone:number|null}} Life */
/** The lives of a container's connections across polls: each with when it was first and last seen (`from`, `to`) and when
 * a poll that succeeded first found it gone (`gone`, null while none has). `poll` takes one poll's connections, each by
 * both its ends (`ends`) and what it is (`what`), or null for a poll that failed, which only marks `unread`.
 * @returns {{lives:Life[],unread:boolean,poll:(found:{ends:string,what:string}[]|null,wall:number,at:number)=>void}} */
export function connectionLives() {
 /** @type {Life[]} */
 const lives=[];
 /** @type {Map<string,Life>} the lives still open, by both their ends */
 const open=new Map();
 const log={lives,unread:false,poll(/** @type {{ends:string,what:string}[]|null} */ found,/** @type {number} */ wall,/** @type {number} */ at) {
  if(!found) { log.unread=true; return; }
  const present=new Set(found.map(one=>one.ends));
  for(const {ends,what} of found) {
   const life=open.get(ends);
   if(life) life.to=wall; else { const born={at,kind:'connection',what,from:wall,to:wall,gone:null}; lives.push(born); open.set(ends,born); }
  }
  for(const [ends,life] of open) if(!present.has(ends)) { life.gone=wall; open.delete(ends); }
 }};
 return log;
}
