import { createReadStream, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

// What the installer reads of the backup store (#5818, ADR 0116): restic's own listings, in a helper that holds no key
// and no network. A backup is two snapshots of one name, `live:<name>` (the whole install, read while it served) and
// `held:<name>` (what changed until the install was held, with the list of what was there). It counts once its held part
// is tagged `good`, which the installer does after both were checked.

const tagged=(snapshot,mark)=>(snapshot.tags || []).find(tag=>tag.startsWith(mark))?.slice(mark.length);
const nameOf=snapshot=>tagged(snapshot,'held:') ?? tagged(snapshot,'live:');

/** The backups that count, newest first: name, the moment it brings back, release, size in bytes, and whether both parts are there. */
export function backupsIn(snapshots) {
 const live=new Set(snapshots.map(snapshot=>tagged(snapshot,'live:')));
 // A tag is a new snapshot beside the old one until restic removes that, so a run cut off there leaves the name twice.
 const good=new Map(snapshots.filter(snapshot=>snapshot.tags?.includes('good') && tagged(snapshot,'held:')).map(snapshot=>[tagged(snapshot,'held:'),snapshot]));
 return [...good].map(([name,snapshot])=>({name,moment:new Date(snapshot.time),release:tagged(snapshot,'release:') || '',size:Number(tagged(snapshot,'size:') || 0),whole:live.has(name)}))
  .sort((one,other)=>other.moment-one.moment);
}

const DAY=86400000;
const day=moment=>Math.floor(moment/DAY);
// The rule: the newest backup of each of the last 7 days that have one, of 4 weeks (from Monday) and of 3 months, in UTC.
const RULE=[[7,day],[4,moment=>Math.floor((day(moment)+3)/7)],[3,moment=>moment.getUTCFullYear()*12+moment.getUTCMonth()]];
/** Those of `backups` (newest first) the rule keeps. */
export function kept(backups) {
 const keep=new Set();
 for(const [count,period] of RULE) {
  const seen=new Set();
  for(const backup of backups) {
   if(seen.size===count) break;
   if(!seen.has(period(backup.moment))) { seen.add(period(backup.moment)); keep.add(backup); }
  }
 }
 return backups.filter(backup=>keep.has(backup));
}
/** The snapshots the install `id` wrote: it names itself in the host of each (scripts/install.sh store_id). */
const madeBy=(snapshots,id)=>snapshots.filter(({hostname})=>hostname===`live-${id}` || hostname===`held-${id}`);
/**
 * The snapshots the install `id` lets go after a good backup: those of every backup of its own the rule does not keep, and
 * of every run of its own that never became one. Another server's, which may be at work this moment, are never its to remove.
 * Those named in `needed` stay whatever the rule says: an update's way back, and the one a restore is bringing back.
 */
export function letGo(snapshots,id,needed=[]) {
 const own=madeBy(snapshots,id), names=new Set([...kept(backupsIn(own)).map(backup=>backup.name),...needed]);
 return own.filter(snapshot=>nameOf(snapshot)!==undefined && !names.has(nameOf(snapshot))).map(snapshot=>snapshot.id);
}

/** The release as `gtmworks restore --version` takes it. */
function versionOf(release) {
 const [,version]=/:v?(\d+\.\d+\.\d+)@/.exec(release) || [];
 if(version) return `v${version}`;
 return /:main@sha256:/.test(release) ? `main@${release.split('@')[1]}` : release;
}
const sized=bytes=>bytes<1e9 ? `${Math.max(1,Math.round(bytes/1e6))} MB` : `${(bytes/1e9).toFixed(1)} GB`;
const line=({name,moment,release,size,whole})=>`${name}  ${moment.toISOString().slice(0,16).replace('T',' ')} UTC  ${sized(size)}  ${versionOf(release) || 'a source install'}${whole?'':'  (a part of it is missing)'}`;

// restic writes a name that is not UTF-8 with a replacement character for each byte, and Node one for several.
const readable=name=>name.replace(/\ufffd+/g,'\ufffd');
/** The nodes of `restic ls --json`, by path. */
async function listed(file) {
 const nodes=new Map();
 for await (const text of createInterface({input:createReadStream(file),crlfDelay:Infinity})) {
  if(!text) continue;
  const {path,type,size=0,mtime}=JSON.parse(text);
  if(path) nodes.set(readable(path),{type,size,mtime});
 }
 return nodes;
}

const KINDS={'8':'file','4':'dir','1':'fifo'};
/**
 * The record of each entry taken before the live part was read (scripts/install.sh backup_walk), without those the store
 * does not hold as recorded, which the held copy then copies. A name that is not UTF-8 cannot be told, so it is copied too.
 */
async function recordHeldBy(listing,recorded) {
 const live=await listed(listing);
 return recorded.split('\n').filter(entry=>{
  const [,size,mode,,,,mtime,,...name]=Buffer.from(entry,'latin1').toString().split(' ');
  const path=name.join(' '), node=live.get(`/${path}`);
  if(!node || path.includes('\ufffd') || node.type!==KINDS[mode?.slice(0,-3)]) return false;
  return node.type!=='file' || (node.size===Number(size) && Math.floor(Date.parse(node.mtime)/1000)===Number(mtime));
 }).map(entry=>`${entry}\n`).join('');
}

// Where a backup's entries are; anything else in the store under a backup's name is one nobody knows.
const ROOTS=new Set(['var','etc','engines','work','.engines','.env.install','engines.list']);
/**
 * What the one check of a backup reads (scripts/install.sh check_read), as read_backup leaves it for an archive: every
 * entry the list of the held moment names, with its kind in the store, and the settings, the list of Engines and each
 * Engine's key. `read` holds what was read back of the held part. Throws when a part of the backup is missing.
 */
async function readForCheck({liveListing,heldListing,read,out}) {
 const live=await listed(liveListing), held=await listed(heldListing);
 const names=readFileSync(join(read,'entries'),'latin1').split('\n').filter(Boolean);
 const entries=[], listing=[];
 let size=0;
 const add=(raw,node)=>{
  const name=raw+(node.type==='dir'?'/':'');
  entries.push(name);
  listing.push(`${{dir:'d',symlink:'l',file:'-'}[node.type] || 'p'}--------- 0/0 ${node.size} 2026-01-01 00:00 ${name}`);
 };
 const known=new Set();
 for(const raw of names) {
  const name=readable(Buffer.from(raw,'latin1').toString());
  const node=held.get(`/data/${name}`) || live.get(`/${name}`);
  if(!node) throw new Error(`A part of this backup is missing from the store. The first missing entry: ${name}`);
  for(let above=name;above;above=above.slice(0,Math.max(0,above.lastIndexOf('/')))) known.add(above);
  size+=node.size;
  add(raw,node);
 }
 // What the store holds beside the list is refused with it: anything in the held part, which was made from the list alone,
 // and anything in the live part outside an install's own folders. (A file or a link that came and went in one of those
 // while the live part was read is in no list, and a restore takes only what the list names.)
 for(const [path,node] of held) if(!['/data','/entries'].includes(path) && !(path.startsWith('/data/') && known.has(path.slice(6)))) add(Buffer.from(path).toString('latin1'),node);
 for(const [path,node] of live) if(!ROOTS.has(path.split('/')[1])) add(Buffer.from(path).toString('latin1'),node);
 mkdirSync(out,{recursive:true});
 const take=(from,name)=>{ try { if(lstatSync(from).isFile()) writeFileSync(join(out,name),readFileSync(from)); } catch(error) { if(error.code!=='ENOENT') throw error; } };
 const lines=list=>list.map(one=>`${one}\n`).join('');
 writeFileSync(join(out,'entries'),lines(entries),'latin1');
 writeFileSync(join(out,'listing'),lines(listing),'latin1');
 writeFileSync(join(out,'size'),`${size}\n`);
 take(join(read,'data/.env.install'),'env.install');
 take(join(read,'data/engines.list'),'engines.list');
 let engines=[];
 try { engines=readdirSync(join(read,'data/.engines')); } catch(error) { if(error.code!=='ENOENT') throw error; }
 for(const engine of engines) if(/^[a-z0-9-]+$/.test(engine)) take(join(read,'data/.engines',engine,'.env'),`engine.${engine}`);
}

// A name in restic's --exclude-file, whole: nothing in it is a pattern, a variable or space to trim.
const literal=name=>`/${name}`.replace(/[\\*?[]/g,'\\$&').replaceAll('$','$$$$').replace(/\s$/,'[$&]');
/**
 * What a restore in place leaves out of the live part (scripts/install.sh store_in_place): what the list of the held moment
 * does not name as the live part has it, and every file the held part has, as it was later. A name that is not UTF-8 cannot
 * be written there; the held part has each of those the list names, and what the list lacks is cleared after.
 */
export function leftOut(live,held,entries) {
 const names=new Set(entries.map(raw=>readable(Buffer.from(raw,'latin1').toString()))), out=['/.env.install','/engines.list','/.engines'];
 // The folders above the install's own are in no list, and hold all of it.
 for(const name of [...names]) for(let at=name.lastIndexOf('/',name.length-2);at>0;at=name.lastIndexOf('/',at-1)) names.add(name.slice(0,at+1));
 for(const [path,{type}] of live) {
  const name=path.slice(1);
  if(!name.includes('\ufffd') && (!names.has(name+(type==='dir'?'/':'')) || (type!=='dir' && held.has(`/data${path}`)))) out.push(literal(name));
 }
 return out;
}

// The folders a restore replaces the contents of, as the helper of scripts/install.sh has them mounted (volumes).
const REPLACED=['var/lib/postgresql/data','etc/postgresql-custom','var/lib/storage','engines','work'];
/**
 * Everything under those folders of `root` that the backup's `entries` do not name as what it is there, removed: what came
 * since, every link, and a file where a folder goes. Before a restore writes there, a pipe or a socket goes too, as one in a
 * file's place would hold it up; once it is `over` they stay. Returns the entries that are not there.
 */
export function clearOthers(root,entries,over=false) {
 const lacking=new Set(entries.filter(entry=>REPLACED.some(folder=>entry.startsWith(`${folder}/`))));
 const at=name=>Buffer.concat([Buffer.from(`${root}/`),Buffer.from(name,'latin1')]);
 const walk=folder=>{
  for(const one of readdirSync(at(folder),{withFileTypes:true,encoding:'buffer'})) {
   const name=`${folder}/${one.name.toString('latin1')}`, entry=name+(one.isDirectory()?'/':'');
   const kept=over?!one.isSymbolicLink():one.isFile() || one.isDirectory();
   if(!kept || !lacking.delete(entry)) rmSync(at(name),{recursive:true,force:true});
   else if(one.isDirectory()) walk(name);
  }
 };
 for(const folder of REPLACED) { lacking.delete(`${folder}/`); walk(folder); }
 return [...lacking];
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
 const [,,command,name,...needed]=process.argv;
 const checked=()=>readFileSync('/checked/entries','latin1').split('\n').filter(Boolean);
 const backups=()=>backupsIn(snapshots()), snapshots=()=>JSON.parse(readFileSync(0,'utf8')) || [];
 try {
  if(command==='record') writeFileSync('/staging/record',await recordHeldBy('/staging/live.json',readFileSync('/staging/recorded','latin1')),'latin1');
  else if(command==='read') await readForCheck({liveListing:'/staging/live.json',heldListing:'/staging/held.json',read:'/staging/read',out:'/checked'});
  else if(command==='list') console.log(backups().map(line).join('\n') || 'The store holds no backup yet.');
  else if(command==='newest') backupsIn(name===undefined?snapshots():madeBy(snapshots(),name)).slice(0,1).forEach(({name,moment})=>console.log(`${name} ${Math.floor(moment/1000)}`));
  else if(command==='has') { const one=backups().find(backup=>backup.name===name); console.log(!one?'none':one.whole?one.size:'part'); }
  else if(command==='release') console.log(backups().find(backup=>backup.name===name)?.release ?? '');
  else if(command==='let-go') console.log(letGo(snapshots(),name,needed).join(' '));
  else if(command==='clear') {
   clearOthers('',checked());
   writeFileSync('/staging/left-out',leftOut(await listed('/staging/live.json'),await listed('/staging/held.json'),checked()).map(one=>`${one}\n`).join(''));
  } else if(command==='whole') {
   const [lacking]=clearOthers('',checked(),true);
   if(lacking!==undefined) throw new Error(`The backup did not come back whole. The first missing entry: ${Buffer.from(lacking,'latin1')}`);
  } else throw new Error('usage: backup-store.mjs record | read | list | newest [<install>] | has <name> | release <name> | let-go <install> [<name>...] | clear | whole');
 } catch(error) { console.error(error.message); process.exitCode=1; }
}
