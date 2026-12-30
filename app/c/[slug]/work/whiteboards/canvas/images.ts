import { toast } from '@/app/toast';
import { imageKinds, largestImage } from '@/lib/whiteboards/image-rules.mjs';
import type { Clip } from '@/lib/whiteboards/loose.mjs';
import { say } from '../words';
import type { BoardMap } from './store';

// The images of an open board in the browser (#5052): sent to the board's own folder, then put down as things on it, and carried
// from one board to another when the person may read both. The server asks the same of each (lib/whiteboards/images.mjs).
export const imageAt = (board: { id: string, company: string }, image: string) => `/api/whiteboards/${board.id}/images/${image}?company=${board.company}`;
const widest = 420;

/** Puts image files on the board, the first round a point and each a little beside the last. */
export async function putImages(map: BoardMap, files: readonly File[], at = map.here()) {
 const { board } = map.get().state; let step = 0;
 for (const file of files) {
  if (!imageKinds.includes(file.type)) { toast(say('imageKind'), { icon: 'x' }); continue; }
  if (file.size > largestImage) { toast(say('imageLarge'), { icon: 'x' }); continue; }
  // How large it is, before it is sent: a file that is no image is not.
  const size = await createImageBitmap(file).then(bitmap => { const { width: w, height: h } = bitmap; bitmap.close(); return { w, h }; }, () => null);
  if (!size) { toast(say('imageKind'), { icon: 'x' }); continue; }
  const sent = await fetch(`/api/whiteboards/${board.id}/images?company=${board.company}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file }).then(async response => response.ok ? (await response.json() as { image: string }).image : null, () => null);
  if (!sent) { toast(say('imageNotSent'), { icon: 'x' }); continue; }
  const by = Math.min(1, widest / Math.max(size.w, size.h)); const place = { x: at.x + step * 24, y: at.y + step * 24 }; step += 1;
  map.put('image', place, { image: sent, title: file.name.replace(/\.\w{2,5}$/, ''), w: Math.max(40, Math.round(size.w * by)), h: Math.max(32, Math.round(size.h * by)) });
 }
}
/** Asks for image files, which go round a point. */
export function pickImages(map: BoardMap, at = map.middle()) {
 const field = document.createElement('input'); field.type = 'file'; field.accept = imageKinds.join(); field.multiple = true;
 field.addEventListener('change', () => { void putImages(map, [...field.files ?? []], at); }); field.click();
}
/** A copy put on this board: its images come along from the board they are on, but for those the person may not read there. */
export async function putClip(map: BoardMap, clip: Clip, at?: { x: number, y: number }, pins = false) {
 const { board } = map.get().state; const images = clip.things.flatMap(thing => typeof thing.data.image === 'string' ? [thing.data.image] : []);
 if (clip.whiteboard === board.id || !images.length) { map.putCopy(clip, at, pins); return; }
 const came = clip.company !== board.company ? [] : await fetch(`/api/whiteboards/${board.id}/images?company=${board.company}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: clip.whiteboard, images }) }).then(async response => response.ok ? (await response.json() as { images: string[] }).images : [], () => []);
 if (came.length < new Set(images).size) toast(say('imagesStayed'), { icon: 'x' });
 const stays = new Set(clip.things.filter(thing => thing.data.image && !came.includes(thing.data.image)).map(thing => thing.id));
 const things = clip.things.filter(thing => !stays.has(thing.id) && !stays.has(thing.data.from) && !stays.has(thing.data.to)); if (things.length) map.putCopy({ ...clip, things }, at, pins);
}
