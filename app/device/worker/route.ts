import { deviceStart } from '@/lib/device-files.mjs';

/** The service worker that keeps the Device app's files on a device (#5796, device/worker.js), of the release now served. Every address
 * of the install is its to hear of, though it answers only the Device app's, so it is allowed the whole of it. */
export async function GET() {
 return new Response((await deviceStart()).worker,{headers:{'Content-Type':'text/javascript; charset=utf-8','Service-Worker-Allowed':'/','Cache-Control':'no-store'}});
}
