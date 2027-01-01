import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { generateInstallEnv } from '../lib/install-env.mjs';
import { accessKey, secretKey } from './s3-store.mjs';
import { alpineImage, copyRepository } from './install-files.mjs';
import { present, skip } from './gateway-docker.mjs';
import { until } from './until.mjs';

// A made-up server for the backup store's tests (#5818): scripts/install.sh as it is, with a `docker` in front of the real
// one. What the installer runs in a helper (restic, tar, node) runs in Docker, over folders of this machine in place of the
// named volumes; the install's own containers are only names, whose pause and release are noted with their moment.

export { skip };
const root=resolve(import.meta.dirname,'..');
const installer=readFileSync(join(root,'scripts/install.sh'),'utf8');
const pinned=name=>new RegExp(`^${name}=(\\S+)$`,'m').exec(installer)[1];
export const resticImage=pinned('restic_image'), nodeImage=pinned('node_image');
const real=spawnSync('sh',['-c','command -v docker'],{encoding:'utf8'}).stdout.trim();
const images=[alpineImage,nodeImage,resticImage];
if(!skip) images.forEach(present);

const run=(command,args,options={})=>new Promise(done=>{
 const child=spawn(command,args,options);
 let stdout='',stderr='';
 child.stdout.on('data',text=>{ stdout+=text; }); child.stderr.on('data',text=>{ stderr+=text; });
 child.on('close',(status,signal)=>done({status,signal,stdout,stderr,said:stdout+stderr}));
 if(child.stdin) { child.stdin.on('error',()=>{}); child.stdin.end(options.input ?? ''); }
});

const standIn=`#!/bin/bash
# shellcheck shell=bash
D=$MACHINE id=\${MACHINE##*/}
note() { echo "$(date +%s%3N) $*" >> "$D/events"; }
paused() { grep -qxF "$1" "$D/paused" 2> /dev/null; }
case "$1" in
  run)
    shift
    # A Company's work disk is there already: its volume is the folder of that name.
    case "$*" in *"/usr/local/bin/work-disk "*) exit 0;; esac
    printf '%q ' run "$@" >> "$D/commands"; echo >> "$D/commands"
    args=(run) named= pass= all="$*"
    while [ $# -gt 0 ]; do
      case " $IMAGES " in *" $1 "*) break;; esac
      case "$1" in
        -v) shift; set -- "\${1/#gtmworks-folder-/gtmworks-work-}" "\${@:2}"; case "$1" in /*) args+=(-v "$1");; *) mkdir -p "$D/volumes/\${1%%:*}"; args+=(-v "$D/volumes/$1");; esac;;
        --name) shift; named=$1; args+=(--name "$1-$id");;
        --volumes-from) shift; case "$1" in
          db) args+=(-v "$D/volumes/database:/var/lib/postgresql/data" -v "$D/volumes/database-config:/etc/postgresql-custom");;
          storage) args+=(-v "$D/volumes/files:/var/lib/storage");; esac;;
        # A disk of its own under the store's folder (diskFor).
        type=bind,source=*,target=/store) if [ -f "$D/disk" ]; then args+=("type=volume,source=$id,target=/store"); else args+=("$1"); fi;;
        *) args+=("$1");;
      esac
      shift
    done
    # An image that is not one of the test's is not here, whatever this computer holds (a work sandbox an install proof built).
    [ $# -gt 0 ] || { echo "no image for: $all" >> "$D/unknown"; echo 'No such image' >&2; exit 125; }
    # What happens on the server or to the store as a step begins: the step's words on the first line, then the script.
    if [ -f "$D/at-step" ] && { read -r wanted < "$D/at-step"; case "$all" in *"$wanted"*) true;; *) false;; esac; }; then
      sed 1d "$D/at-step" > "$D/step-hook"; rm -f "$D/at-step"
      "$REAL" run --rm -v "$D:/machine" -v "$BUCKET:/bucket" -w /machine/volumes ${nodeImage} sh -e /machine/step-hook || exit 1
    fi
    if [ -f "$D/inspect" ]; then seen=$("$REAL" create "\${args[@]:1}" "$@") && "$REAL" inspect "$seen" >> "$D/inspected" && "$REAL" rm -f "$seen" > /dev/null; fi
    [ -n "$named" ] || args+=(--name "helper-$id-$$")
    case "$all" in *BACKUP_PASS=*) pass=\${all#*BACKUP_PASS=}; pass=\${pass%% *};; esac
    case "$all" in *"--network host"*) note "store \${pass:-step}";; *) note "helper \${pass:-step}";; esac
    # A run cut off in this step, as a server that loses its power is: once the step has begun, or once the bucket took as
    # many more objects as the file's second line says, its helper and the installer end at once. A quick step may be over
    # before a busy machine looks at it, which ends the wait too: the installer goes no further either way. One that must not
    # finish names on the third line how the bucket behaves from here.
    if [ -f "$D/cut" ] && { read -r wanted < "$D/cut"; case "$all" in *"$wanted"*) true;; *) false;; esac; }; then
      more=$(sed -n 2p "$D/cut"); behaves=$(sed -n 3p "$D/cut"); had=$(cat "$BUCKET/s3-puts" 2> /dev/null | wc -l)
      rm -f "$D/cut"
      [ -z "$behaves" ] || printf %s "$behaves" > "$BUCKET/s3-mode"
      "$REAL" "\${args[@]}" "$@" > /dev/null 2>&1 < /dev/null &
      helper=$!
      over() { ! kill -0 "$helper" 2> /dev/null; }
      if [ -n "$more" ]; then until over || [ "$(cat "$BUCKET/s3-puts" 2> /dev/null | wc -l)" -ge $((had + more)) ]; do sleep 0.05; done
      else until over || [ -n "$("$REAL" ps -q --filter "name=$id")" ]; do sleep 0.05; done; fi
      note cut
      "$REAL" ps -q --filter "name=$id" | xargs -r "$REAL" kill > /dev/null 2>&1
      kill -KILL 0
    fi
    "$REAL" "\${args[@]}" "$@"; exit $?;;
  rm) case "$3" in gtmworks-install-backup-*)
    # Docker still at the removal of a helper that was cut off (stillRemoving): it refuses to remove it twice.
    if [ -f "$D/removing" ]; then
      rm -f "$D/removing"
      echo "Error response from daemon: removal of container $3 is already in progress" >&2; exit 1
    fi
    "$REAL" rm -f "$3-$id"; exit $?;; esac;;
  volume)
    name=\${!#}; name=\${name/#gtmworks-folder-/gtmworks-work-}
    case "$2" in
      create) mkdir -p "$D/volumes/$name"; exit 0;;
      inspect) [ -d "$D/volumes/$name" ]; exit $?;;
      rm)
        [ -d "$D/volumes/$name" ] || exit 0
        # Docker keeps a volume as long as a container that has it is there, one it is still removing included.
        if [ -n "$("$REAL" ps -aq --filter "name=gtmworks-install-backup-store-$id")" ]; then echo "volume $name is in use" >&2; exit 1; fi
        # What a backup kept on this server at its largest, but for restic's own lists, is read as it goes.
        "$REAL" run --rm -v "$D/volumes:/volumes" ${alpineImage} sh -c 'cd "/volumes/$1" && find . -path ./cache -prune -o -type f -exec stat -c "%s %n" {} +; rm -rf "/volumes/$1"' sh "$name" >> "$D/staged"
        exit 0;;
    esac;;
  pause)
    if [ ! -s "$D/paused" ] && [ -f "$D/at-hold" ]; then
      mv "$D/at-hold" "$D/held-hook"
      "$REAL" run --rm -v "$D:/machine" -v "$BUCKET:/bucket" -w /machine/volumes ${nodeImage} sh -e /machine/held-hook || exit 1
    fi
    echo "$2" >> "$D/paused"; note "pause $2"; exit 0;;
  unpause) sed -i "/^$2$/d" "$D/paused"; note "unpause $2"; exit 0;;
  ps)
    case "$*" in *status=restarting*|*id=*|*label=*) exit 0;; esac
    printf '%s\\n' "$*" | sed -n 's/.*name=^\\([^$]*\\)\\$.*/\\1/p'; exit 0;;
  stop) shift; printf '%s\\n' "$@" >> "$D/stopped"; exit 0;;
  inspect)
    if grep -qxF "\${!#}" "$D/stopped" 2> /dev/null; then echo false; exit 0; fi
    held=false; ! paused "\${!#}" || held=true
    case "$3" in *Running*Paused*) echo "true $held healthy";; *Paused*) echo "$held";; *) echo healthy;; esac
    exit 0;;
  compose)
    case "$*" in
      *"--status restarting"*) exit 0;;
      *" ps "*) echo "\${!#}"; exit 0;;
      *"company_engines"*) for engine in $(cat "$D/engines"); do echo "http://gtmworks-engine-$engine:8642"; done; exit 0;;
      *"moved main agents"*|*"new profile agents"*|*"empty install"*) echo 0; exit 0;;
      *"agents shape"*) echo none; exit 0;;
      *"moved main companies"*) exit 0;;
      *"--single-transaction"*) cat >> "$D/migrated"; exit 0;;
      *psql*) cat > /dev/null; echo t; exit 0;;
    esac;;
esac
echo "docker $*" >> "$D/unknown"
exit 0
`;

/** A script in a helper as root, over the whole machine at /machine: what a test writes as a container would, or reads. */
export async function within(machine,script,image=alpineImage,...more) {
 const {status,stdout,said}=await run(real,['run','--rm','-v',`${machine.at}:/machine`,'-w','/machine/volumes',image,...(more.length?more:['sh','-ec',script])]);
 if(status!==0) throw new Error(said);
 return stdout;
}

// Two Engines, a work folder each, a database, stored files: owners, modes, a file of two names, names a listing would trip
// on, the links and caches a backup leaves out, and 48 MB nothing can compress.
const data=`
 mkdir -p database/base database-config files/tenant gtmworks-install_hermes/agents gtmworks-install_hermes/cache/uv gtmworks-install_hermes/installs \\
  gtmworks-engine-second/profiles gtmworks-work-first/co-first/.cache "gtmworks-work-second/ag-second/to be continued.."
 for one in 1 2 3; do head -c 16000000 /dev/urandom > files/tenant/film-$one.bin; done
 printf 'a row' > database/base/16384; printf 'gone soon' > database/base/16385; chown -R 101:102 database database-config; chmod 700 database; chmod 600 database/base/*
 printf 'shared_buffers' > database-config/custom.conf
 printf 'an upload' > files/tenant/upload.png; printf 'removed before the hold' > files/tenant/removed.png
 printf 'the team says this' > gtmworks-install_hermes/agents/SOUL.md; chmod 600 gtmworks-install_hermes/agents/SOUL.md; chown -R 10000:10000 gtmworks-install_hermes
 ln -s SOUL.md gtmworks-install_hermes/agents/latest.md; printf cached > gtmworks-install_hermes/cache/uv/wheel; printf env > gtmworks-install_hermes/installs/python
 printf 'the second team' > gtmworks-engine-second/profiles/MEMORY.md
 printf 'the brief' > gtmworks-work-first/co-first/brief.md; ln gtmworks-work-first/co-first/brief.md gtmworks-work-first/co-first/brief-again.md; ln -s brief.md gtmworks-work-first/co-first/link.md
 printf 'a file' > gtmworks-work-first/co-first/folder-later; printf old > gtmworks-work-first/co-first/removed.md; printf cache > gtmworks-work-first/co-first/.cache/big
 printf 'a guide' > "gtmworks-work-second/ag-second/How to link to your shop.md"; printf 'a picture' > "gtmworks-work-second/ag-second/Lead -> Sale.png"
 printf 'a list' > gtmworks-work-second/ag-second/łódź.md; printf 'a chapter' > "gtmworks-work-second/ag-second/to be continued../part 2.md"; chmod 640 gtmworks-work-second/ag-second/łódź.md
`;
const sqlite=statement=>`const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('/machine/volumes/gtmworks-install_hermes/state.db'); db.exec(${JSON.stringify(statement)});`;
/** One statement in the first Engine's SQLite database, or, with `ask`, what it answers. */
export const engineDatabase=(machine,statement)=>within(machine,'',nodeImage,'node','-e',sqlite(statement));

/** An install on a server of its own, `empty` or with the data above, whose store is a folder beside it or the `bucket`. */
export async function machineFor(t,{empty=false,bucket=null}={}) {
 const at=mkdtempSync(join(tmpdir(),'gtmworks-store-')), install=join(at,'install');
 const machine={at,install};
 chmodSync(at,0o755);
 t.after(async()=>{ spawnSync('sh',['-c',`"${real}" ps -aq --filter "name=${basename(at)}" | xargs -r "${real}" rm -f`]); await run(real,['run','--rm','-v',`${at}:/machine`,alpineImage,'sh','-c','rm -rf /machine/* /machine/.[!.]*']); rmSync(at,{recursive:true,force:true}); });
 for(const folder of ['install/scripts','install/.engines/first','install/.engines/second','install/lib','bin','volumes','store']) mkdirSync(join(at,folder),{recursive:true});
 for(const file of ['scripts/install.sh','scripts/engine-template.yml',...readdirSync(join(root,'lib')).filter(name=>name.endsWith('.mjs')).map(name=>`lib/${name}`)]) copyFileSync(join(root,file),join(install,file));
 copyRepository(install);
 writeFileSync(join(install,'.env.install'),Object.entries(generateInstallEnv()).map(([name,value])=>`${name}=${value}\n`).join(''),{mode:0o600});
 writeFileSync(join(install,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n');
 for(const [engine,volume,key] of [['first','gtmworks-install_hermes','a1'],['second','gtmworks-engine-second','b2']])
  writeFileSync(join(install,`.engines/${engine}/.env`),`ENGINE_NAME=gtmworks-engine-${engine}\nENGINE_KEY=${key.repeat(32)}\nENGINE_VOLUME=${volume}\nENGINE_NETWORK=gtmworks-engine-${engine}\n`,{mode:0o600});
 writeFileSync(join(at,'engines'),'first second\n');
 writeFileSync(join(at,'bin/docker'),standIn,{mode:0o755});
 if(!empty) { await within(machine,data); await engineDatabase(machine,"pragma journal_mode=wal; create table notes(text); insert into notes values('before')"); }
 const env={...process.env,PATH:`${at}/bin:${process.env.PATH}`,MACHINE:at,REAL:real,IMAGES:images.join(' '),GTMWORKS_BACKUP_SPARE:'64',BUCKET:bucket?.folder ?? at};
 const started=(args,options={})=>run('sh',args,{cwd:install,detached:true,...options,env:{...env,...options.env}});
 machine.run=(args,options)=>started(['scripts/install.sh',...args],options);
 machine.shell=(script,options)=>started(['-c',script],options);
 machine.within=script=>within(machine,script);
 machine.file=name=>existsSync(join(at,name))?readFileSync(join(at,name),'utf8'):'';
 machine.write=(name,text)=>writeFileSync(join(at,name),text);
 // The store's helper of a run that was cut off, which Docker is still removing: its name and its volume are taken until the
 // installer has asked once more (#5902).
 machine.stillRemoving=async()=>{
  // The create may be refused, which is left so: Docker then really is at that removal, and the name is taken as it should be.
  await run(real,['create','--name',`gtmworks-install-backup-store-${basename(at)}`,alpineImage,'true']);
  machine.write('removing','');
 };
 machine.clear=(...names)=>names.forEach(name=>existsSync(join(at,name))&&renameSync(join(at,name),join(at,`${name}.old`)));
 machine.setting=name=>new RegExp(`^${name}=(.*)$`,'m').exec(readFileSync(join(install,'.env.install'),'utf8'))?.[1];
 machine.address=bucket?.address ?? join(at,'store');
 machine.name=(password='',{address=machine.address,key=accessKey,secret=secretKey}={},env={})=>
  machine.run(['store','name'],{input:[address,...(address.startsWith('/')?[]:[key,secret]),password].join('\n')+'\n',env});
 return machine;
}

const bytes=noted=>readFileSync(noted,'utf8').split('\n').filter(Boolean).reduce((sum,line)=>sum+Number(line.split(' ')[1]),0);
/** The bucket of tests/s3-store.mjs, in a process of its own; `mode` tells it how to behave from now on. */
export async function bucketFor(t) {
 const folder=mkdtempSync(join(tmpdir(),'gtmworks-bucket-'));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 // Made here first: a hook at the hold writes it as root, and one root made could not be written by this test's own user.
 writeFileSync(join(folder,'s3-mode'),'');
 const child=spawn(process.execPath,[join(root,'tests/s3-store.mjs'),folder],{stdio:'inherit'});
 t.after(()=>child.kill());
 await until(()=>existsSync(join(folder,'s3-port')) && readFileSync(join(folder,'s3-port'),'utf8'),'the bucket to listen');
 return {folder,address:`http://127.0.0.1:${readFileSync(join(folder,'s3-port'),'utf8')}/backups`,mode:mode=>writeFileSync(join(folder,'s3-mode'),mode),
  sent:()=>bytes(join(folder,'s3-puts')),read:()=>bytes(join(folder,'s3-gets'))};
}

/** The store of `machine` on a disk of its own, of `size` (40m), which a program can fill. */
export function diskFor(t,machine,size) {
 const name=basename(machine.at);
 spawnSync(real,['volume','create','--driver','local','--opt','type=tmpfs','--opt','device=tmpfs','--opt',`o=size=${size}`,name]);
 // It lasts as long as something has it mounted.
 spawnSync(real,['run','-d','--rm','--name',`disk-${name}`,'-v',`${name}:/disk`,alpineImage,'sleep','600']);
 machine.write('disk','');
 t.after(()=>{ spawnSync(real,['rm','-f',`disk-${name}`]); spawnSync(real,['volume','rm','-f',name]); });
}
/** What a test does to the store of `machine` by hand, with restic, as anyone who holds its password could. */
export const byHand=(machine,script)=>run(real,['run','--rm','--network','host','-v',`${machine.at}:/machine`,'-v',`${machine.at}/store:/store`,'-e','RESTIC_REPOSITORY=/store','-e','RESTIC_PASSWORD='+machine.setting('GTMWORKS_BACKUP_STORE_PASSWORD'),'--entrypoint','sh',resticImage,'-ec',script])
 .then(({status,stdout,said})=>{ if(status!==0) throw new Error(said); return stdout; });

const listing=folder=>`cd ${folder} && find . -mindepth 1 | LC_ALL=C sort | while IFS= read -r one; do [ -d "$one" ] && stat -c '%a %u:%g dir %n' "$one" || printf '%s %s\\n' "$(stat -c '%a %u:%g' "$one")" "$(sha256sum "$one")"; done`;
/** Every entry of the install as a backup takes it: mode, owner, content. */
export const asItIs=async machine=>{
 const all=await within(machine,`mkdir -p /all/var/lib/postgresql /all/etc /all/var/lib /all/engines /all/work
  cp -a database /all/var/lib/postgresql/data; cp -a database-config /all/etc/postgresql-custom; cp -a files /all/var/lib/storage
  cp -a gtmworks-install_hermes /all/engines/first; cp -a gtmworks-engine-second /all/engines/second; cp -a gtmworks-work-first /all/work/first; cp -a gtmworks-work-second /all/work/second
  rm -rf /all/engines/*/cache /all/engines/*/installs /all/engines/*/environments /all/work/first/co-first/.cache /all/var/lib/postgresql/data/postmaster.pid; find /all -type l -exec rm {} +
  ${listing('/all')}`);
 return all.split('\n').filter(line=>/\.\/(var\/lib\/(postgresql\/data|storage)|etc\/postgresql-custom|engines\/|work\/)/.test(line));
};
/** The same of an archive in the install's folder. */
export const inArchive=async (machine,archive)=>{
 const all=await within(machine,`mkdir /all && tar -xzpf /machine/install/${archive} --numeric-owner -C /all && ${listing('/all')}`);
 return all.split('\n').filter(line=>/\.\/(var\/lib\/(postgresql\/data|storage)|etc\/postgresql-custom|engines\/|work\/)/.test(line));
};
