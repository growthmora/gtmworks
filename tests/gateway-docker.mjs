import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// What a test that runs the install's own gateway in Docker needs (tests/pair-gateway.test.mjs, #3651;
// tests/gateway-headers.test.mjs, #3788): the gateway and node images the install pins, a docker call, whether Docker is
// reachable, and an image fetched by its pinned reference.

const root=resolve(import.meta.dirname,'..');
export const gatewayImage=/^ {4}image: (nginx:\S+)$/m.exec(readFileSync(join(root,'docker-compose.install.yml'),'utf8'))?.[1];
export const nodeImage=/^node_image='([^']+)'$/m.exec(readFileSync(join(root,'scripts/ci-install-lib.sh'),'utf8'))?.[1];
export const docker=(/** @type {string[]} */ ...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const reachable=spawnSync('docker',['info'],{stdio:'ignore'}).status===0;
/** The `skip` of a case that needs Docker: on CI a missing daemon fails it; elsewhere it is skipped, saying why. */
export const skip=reachable?false:process.env.CI?false:'Docker is not reachable here';

/** An image by its pinned reference, from mirror.gcr.io first (Docker Hub limits a cloud session's pulls, #3624). */
export function present(/** @type {string} */ image) {
 if(spawnSync('docker',['image','inspect',image],{stdio:'ignore'}).status===0) return;
 const [name]=image.split('@');
 const mirrored=`mirror.gcr.io/library/${name}`;
 if(spawnSync('docker',['pull','-q',mirrored],{stdio:'ignore'}).status===0) { docker('tag',mirrored,name); if(spawnSync('docker',['image','inspect',image],{stdio:'ignore'}).status===0) return; }
 docker('pull','-q',image);
}
