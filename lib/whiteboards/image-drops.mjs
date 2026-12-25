import { bucket } from './images.mjs';

// The images of whiteboards deleted for good (#5052): each such board's id waits on `whiteboard_image_drops` until its folder is
// empty. It waits ten minutes at least, for an image that was still on its way when the board went. Each pass is safe to repeat.
const waits = 10 * 60 * 1000;
/** @param {any} db the worker's client @param {{now?:()=>number}} [options] @returns {Promise<number>} how many images went */
export async function emptyDeletedBoards(db, { now = Date.now } = {}) {
 const { data, error } = await db.from('whiteboard_image_drops').select('board_id,dropped_at').order('dropped_at').limit(50);
 if (error) throw new Error(`Deleted whiteboards could not be read: ${error.message}`);
 const files = db.storage.from(bucket); let gone = 0;
 for (const { board_id: board, dropped_at: at } of data ?? []) {
  const { data: left, error: unread } = await files.list(board, { limit: 1000 });
  if (unread) throw new Error(`A deleted whiteboard's images could not be listed: ${unread.message}`);
  if (left?.length) {
   const { error: kept } = await files.remove(left.map((/** @type {{name:string}} */ file) => `${board}/${file.name}`));
   if (kept) throw new Error(`A deleted whiteboard's images could not be removed: ${kept.message}`);
   gone += left.length;
  } else if (now() - Date.parse(at) >= waits) {
   const { error: stays } = await db.from('whiteboard_image_drops').delete().eq('board_id', board);
   if (stays) throw new Error(`A deleted whiteboard could not be let go of: ${stays.message}`);
  }
 }
 return gone;
}
