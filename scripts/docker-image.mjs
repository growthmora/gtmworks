// An image a test or a lane runs, by its pinned reference: present already, or pulled by its digest from mirror.gcr.io
// first, since Docker Hub limits a cloud session's pulls (#3624), then from its own registry: for the browser lanes'
// gateway (scripts/lane-gateway.mjs, #3789).
import { execFileSync, spawnSync } from 'node:child_process';

const inspected = (/** @type {string} */ image) => spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status === 0;

/** Makes `image` (a `name:tag@sha256:…` reference of Docker Hub's library) present on this Docker machine, and returns
 * the reference to run it by: the image's own, or the mirror's of the very same digest. */
export function present(/** @type {string} */ image) {
 if (inspected(image)) return image;
 const [named, digest] = image.split('@');
 const mirrored = `mirror.gcr.io/library/${named.split(':')[0]}@${digest}`;
 if (digest && (inspected(mirrored) || spawnSync('docker', ['pull', '-q', mirrored], { stdio: 'ignore' }).status === 0)) return mirrored;
 execFileSync('docker', ['pull', '-q', image], { stdio: 'ignore' });
 return image;
}
