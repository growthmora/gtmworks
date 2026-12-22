// Where the pair handoff proof's browser and probes ran, beside the install they measure (#3755). On the standard
// four-CPU runner the proof's own work (its browser, its probe thread, its main thread) took 1–1.4 of the four CPUs in
// the seconds Members waited over the limit (docs/measurements/pair-handoff-load.md), so the browser and probes are
// separated from the install's host: scripts/pair-driver.mjs runs them, and the proof drives it from the install's host.
// A separation is claimed only for compute shown to be distinct: each side's kernel, by its boot id, which every
// container on a host shares with it (Docker-in-Docker on loopback included, scripts/ci-install-machine.sh), so a second
// container on the install's runner is never taken for another host. Each identity is read on its own side: the
// install's from a container on the install's Docker, the driver's by the driver itself.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** @typedef {{boot:string|null,cpus:number|null,cpu:string|null,kernel:string|null}} HostIdentity */

const bootId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const read=(/** @type {string} */ file)=>{ try { return readFileSync(file,'utf8'); } catch { return null; } };

/** This host's identity, from its own kernel: its boot id, how many CPUs it shows, their model and the kernel's release.
 * A file that cannot be read leaves its part null. @param {{proc?:string}} [options] @returns {HostIdentity} */
export function hostIdentity({proc='/proc'}={}) {
 const boot=read(join(proc,'sys/kernel/random/boot_id'))?.trim()??null;
 const cpuinfo=read(join(proc,'cpuinfo'));
 const models=cpuinfo?[...cpuinfo.matchAll(/^model name\s*:\s*(.+)$/gm)].map(found=>found[1].trim()):[];
 const processors=cpuinfo?(cpuinfo.match(/^processor\s*:/gm)??[]).length:0;
 return {boot:boot&&bootId.test(boot)?boot:null,cpus:processors||null,cpu:models[0]??null,kernel:read(join(proc,'sys/kernel/osrelease'))?.trim()||null};
}

/** The shell command that prints a host's identity's parts from a container on it (busybox or coreutils alike). */
export const identityCommand=['sh','-c','cat /proc/sys/kernel/random/boot_id; grep -c ^processor /proc/cpuinfo; grep -m1 "^model name" /proc/cpuinfo | sed "s/^[^:]*: *//"; cat /proc/sys/kernel/osrelease'];

/** The identity `identityCommand` printed. @param {string} out @returns {HostIdentity} */
export function hostIdentityFrom(out) {
 const [boot,cpus,cpu,kernel]=String(out??'').split('\n').map(line=>line.trim());
 return {boot:boot&&bootId.test(boot)?boot:null,cpus:Number(cpus)||null,cpu:cpu||null,kernel:kernel||null};
}

/** The most the two clocks may disagree, start to end, or a reading's round trip, for the probes' samples to sit on the
 * run's own clock within a few ms of their window's bounds (ms). A wait is measured on the driver's clock alone. */
export const clockTolerance=50;

/** Whether the browser and probes (`driver`) ran on another host than the install: a pass only when both boot ids were
 * read and differ, and, for a driver, its clock was read at the start and the end within `clockTolerance`. A boot id
 * shows another kernel, which a second container or Docker-in-Docker on the install's runner never has; it does not show
 * that the two kernels' machines share no physical CPU, which the evidence records (`cpus`, `cpu`) for review. The same
 * boot id is recorded as `same host`, inconclusive for the separation (never a failure of the install, never a pass);
 * an identity not read, or a clock not trusted, is inconclusive too. The run's verdict excludes this claim on its own
 * (`separateClaims`), so a run without a second host is still judged by its journeys.
 * @param {{install?:HostIdentity|null,driver?:HostIdentity|null,clock?:{start?:{offset:number,trip:number}|null,end?:{offset:number,trip:number}|null}|null}} placement */
export function separatePlacement({install=null,driver=null,clock=null}={}) {
 const valid=(/** @type {HostIdentity|null} */ side)=>Boolean(side?.boot&&bootId.test(side.boot));
 if(!valid(install)||!valid(driver)) return {verdict:'inconclusive',where:'not identified',reason:`the ${!valid(install)?'install':'driver'}'s host was not identified: no separation is shown`,install,driver};
 if(install?.boot===driver?.boot) return {verdict:'inconclusive',where:'same host',reason:'the browser and probes ran on the same host as the install (one kernel): no separation is shown',install,driver};
 const {start,end}=clock??{};
 if(!start||!end||start.trip>clockTolerance||end.trip>clockTolerance||Math.abs(end.offset-start.offset)>clockTolerance) return {verdict:'inconclusive',where:'another host',reason:`the driver's clock was not read within ${clockTolerance} ms at the start and the end: its samples' place on the run's clock is not shown`,install,driver,clock};
 return {verdict:'pass',where:'another host',reason:`the browser and probes ran on another kernel than the install's (${driver?.boot?.slice(0,8)} against ${install?.boot?.slice(0,8)}), their clocks within ${clockTolerance} ms`,install,driver,clock};
}
