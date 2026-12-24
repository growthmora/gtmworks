import { readWhole } from './read-whole.mjs';

const bucket='screen-notes';
const day=24*60*60*1000;

/**
 * The Screen notes' pictures the worker looks after (#4104, ADR 0077): a live or closed note's picture is dropped thirty
 * days after it became so, its words kept; every path on `screen_note_picture_drops` (a deleted note, a deleted account
 * or Company) is removed from the private `screen-notes` bucket. Each pass is safe to repeat.
 * @param {import('@supabase/supabase-js').SupabaseClient} db the worker's elevated client
 * @param {{now?:()=>Date}} [options]
 * @returns {Promise<number>} paths dropped from storage
 */
export async function keepScreenNotePictures(db,{now=()=>new Date()}={}) {
 const cutoff=now().getTime()-30*day;
 const {data:rows,error}=await readWhole(()=>db.from('screen_notes').select('id,picture,closed_at,live_at,picture_deleted_at')
  .not('picture','is',null).in('state',['live','closed']).order('id'));
 if(error) throw new Error(`Screen notes' pictures could not be read: ${error.message}`);
 for(const row of rows??[]) {
  const since=Date.parse(row.closed_at??row.live_at??'');
  if(!Number.isFinite(since)||since>cutoff) continue;
  const {error:queued}=await db.from('screen_note_picture_drops').upsert({path:row.picture},{onConflict:'path',ignoreDuplicates:true});
  if(queued) throw new Error(`A Screen note picture could not be queued for deletion: ${queued.message}`);
  const {error:cleared}=await db.from('screen_notes').update({picture:null,picture_deleted_at:now().toISOString(),updated_at:now().toISOString()})
   .eq('id',row.id).eq('picture',row.picture);
  if(cleared) throw new Error(`A Screen note picture could not be let go of: ${cleared.message}`);
 }
 const {data:drops,error:dropsError}=await db.from('screen_note_picture_drops').select('path').order('dropped_at').limit(100);
 if(dropsError) throw new Error(`Screen note picture drops could not be read: ${dropsError.message}`);
 if(!drops?.length) return 0;
 const paths=drops.map(row=>row.path);
 const {error:removeError}=await db.storage.from(bucket).remove(paths);
 if(removeError) throw new Error(`Screen note pictures could not be removed: ${removeError.message}`);
 const {error:deleted}=await db.from('screen_note_picture_drops').delete().in('path',paths);
 if(deleted) throw new Error(`Screen note picture drops could not be cleared: ${deleted.message}`);
 return paths.length;
}
