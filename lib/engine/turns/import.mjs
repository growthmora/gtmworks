import { createHash, randomUUID } from 'node:crypto';
import { sessionIdLike } from '../sessions.mjs';
import { manage, reachable } from '../wire.mjs';
import { logActionFailure } from '../../diagnostics.mjs';
import { call, linkOf, NotSent, ready, Refused } from './socket.mjs';

// Import (#1498, #1753): a Claude Code or Codex log a person uploaded, imported by the Engine into the Agent's profile.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The logs of another app the Engine's importer reads (hermes_cli/foreign_sessions.py _SOURCES): under the home of the
// process that serves the socket, which is the root its files route writes under (/opt/data in the pinned image), each
// in a folder of its own one level down (Claude Code's `projects/*/*.jsonl`, Codex's `sessions/**/rollout-*.jsonl`, under
// the CODEX_HOME scripts/engine-template.yml gives the Engine).
const foreignPlaces={claude:{folder:'.claude/projects',file:name=>`${name}.jsonl`},codex:{folder:'imported/codex/sessions',file:name=>`rollout-${name}.jsonl`}};
// How long the Engine may take to write and to read a log of its largest (32 MB, foreign_sessions_browser.py).
const importTime=60000;

/**
 * A session another app wrote, a Claude Code or a Codex log a person uploaded, imported into the Agent's profile by the
 * Engine's own importer (#1498, docs/engine-probes/conversation-socket.md section 14), as Hermes Desktop imports one: the
 * importer reads only logs on the Engine's own disk, by the handle it lists them by, so the log is written there first
 * through the Engine's files route, in a folder of its own, imported by its handle (session.foreign.import), and its
 * folder removed again whatever the answer. gtmworks reads nothing of the log. `again` is an import the profile already
 * held, the Engine's first one: one foreign session is imported once per profile.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{source:'claude'|'codex',data:Uint8Array}} log
 * @returns {Promise<{state:'imported',session:string,again:boolean}|{state:'notSession'|'tooLarge'|'unreachable'|'unknown'}>}
 */
export async function importSession(connection,{source,data}) {
 const place=foreignPlaces[source];
 if(!place||!reachable(connection)) return {state:'unreachable'};
 const link=linkOf(connection);
 if(!await ready(link)) return {state:'unreachable'};
 const name=randomUUID();
 const folder=`${place.folder}/gtmworks-${name}`;
 let placed=null, asked=false;
 try {
  const written=await manage(connection,'/api/files/upload',{method:'POST',timeout:importTime,
   body:{path:`${folder}/${place.file(name)}`,data_url:`data:application/octet-stream;base64,${Buffer.from(data).toString('base64')}`,overwrite:false}});
  placed=typeof written.result?.path==='string'&&written.result.path.startsWith('/')?written.result.path:null;
  if(!written.response.ok||!placed) return {state:'unreachable'};
  // The handle the Engine lists a log by (foreign_sessions_browser.py _candidates): never a path, which a request may not name.
  const handle=createHash('sha256').update(`${source}:${placed}`).digest('hex');
  // Once the import is asked, an answer lost or unreadable may still have imported it: that outcome is unknown, and the
  // same log imported again is answered with the first import (line 14.10), so a retry is safe.
  asked=true;
  const imported=await call(link,'session.foreign.import',{id:handle,profile:connection.profile},importTime);
  const session=String(imported?.session_id??'');
  if(!sessionIdLike.test(session)) return {state:'unknown'};
  return {state:'imported',session,again:imported?.already_imported===true};
 } catch(error) {
  // The importer's refusals of the log itself (-32602), in the Engine's words (section 14, lines 14.14 and 14.15).
  if(error instanceof Refused&&error.code===-32602&&/no readable conversation/i.test(error.message)) return {state:'notSession'};
  if(error instanceof Refused&&error.code===-32602&&/exceeds/i.test(error.message)) return {state:'tooLarge'};
  // A socket closed before the import was sent (NotSent) asked nothing of the Engine: that is unreachable, not unknown.
  return {state:asked&&!(error instanceof Refused)&&!(error instanceof NotSent)?'unknown':'unreachable'};
 } finally {
  // The Engine lists any log left there to whoever asks; once imported, its session holds what it needs. Its folder is
  // removed by the name gtmworks chose, whatever the upload answered: one written while its answer was lost goes too.
  // A removal that fails is logged, never the log's name or bytes: the folder is gtmworks's own, and the import's answer
  // stands, since the session is the profile's already.
  const removed=await manage(connection,'/api/files',{method:'DELETE',body:{path:folder,recursive:true}}).then(answer=>answer.response.ok||answer.response.status===404,()=>false);
  if(!removed) logActionFailure('conversation',new Error('Imported session file not removed from the Engine'));
 }
}
