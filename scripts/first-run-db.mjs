import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encryptSecret } from '../lib/agent-crypto.mjs';
import { hermesHostOf, lane, originOf, portOf } from '../tests/lane.mjs';
const root=process.cwd();
// The local stacks point the waiting Engine record at their own fake Hermes (#380): the record is the only place the app
// and worker read its address and key, and a first-run reset starts from an install the installer would have registered.
const localEncryptionKey='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const engineAddress=()=>`http://${hermesHostOf(lane)}:8642`;
// One ciphertext for this local process: the same reset run twice builds the same SQL, and both decrypt to the fake's key.
const localEngineCipher=encryptSecret('test-only-key',process.env.WEBHOOK_ENCRYPTION_KEY||localEncryptionKey);
const quote=value=>`'${value.replaceAll("'","''")}'`;
// A browser test worker runs on its own local stack (tests/lane.mjs, #69): lane n has the app on port 3000+n and every
// Supabase port moved by 100*n. Outside a worker the lane is 0, the stack every other script uses.
const api=`http://127.0.0.1:${portOf('api')}`;

export function assertLocalTarget(baseURL, apiURL=process.env.NEXT_PUBLIC_SUPABASE_URL || api) {
 if(baseURL!==originOf() || apiURL!==api) throw new Error('First-run tests refuse non-local targets');
}
// psql in the lane's own database container, over its socket: one call is a tenth of a second, where `npx supabase db query`
// spent more than one starting the CLI, and a browser test that reads the database ten times sat near its timeout (#2833).
// The container is named from supabase/config.toml's project_id, as the stack that serves the app was started from it.
const container=()=>{
 const project=readFileSync(join(root,'supabase/config.toml'),'utf8').match(/^project_id\s*=\s*"([a-zA-Z0-9_-]+)"/m)?.[1];
 if(!project) throw new Error('Local Supabase project_id is missing or invalid');
 return `supabase_db_${project}${lane?`-lane-${lane}`:''}`;
};
// On a host whose Docker listens at the root socket (the install lane's own DOCKER_HOST points at its machine), name it;
// on a rootless host that socket is absent and DOCKER_HOST or the active context answers (#3823).
export const hostDocker=()=>existsSync('/var/run/docker.sock')?['--host','unix:///var/run/docker.sock']:[];
const psql=(user,flags,sql)=>execFileSync('docker',[...hostDocker(),'exec','-i',container(),'psql','-X','-h','/var/run/postgresql','-U',user,'-d','postgres','-v','ON_ERROR_STOP=1',...flags,'--file=-'],{cwd:root,encoding:'utf8',input:sql});
// The rows come back as one JSON array, each value in its JSON type; a statement that writes and returns rows is a CTE the
// array is read from, as Postgres runs a writing statement only at the top of a WITH.
function localRun(sql,baseURL) {
 assertLocalTarget(baseURL);
 return psql('postgres',['-At'],`with q as (${sql.replace(/[;\s]+$/,'')}\n) select coalesce(json_agg(q),'[]'::json) from q`);
}
// A statement whose rows nobody reads (a DO block, a write that returns nothing).
export function localStatement(sql,baseURL) {
 assertLocalTarget(baseURL);
 psql('postgres',[],sql);
}
export function localQuery(sql,baseURL) {
 const result=JSON.parse(localRun(sql,baseURL));
 if(!Array.isArray(result)) throw new Error('Local query returned an unexpected JSON result');
 return result;
}
// A reset meets the lane's own app in a deadlock when one of its sessions holds a lock the truncate needs while
// waiting for one the truncate holds (#326). Postgres rolls the whole transaction back and names the deadlock, so
// nothing was reset and the same reset is run again, up to five attempts, as freshSeed does (tests/fresh-seed.ts).
// Any other failure is the reset's own and is raised at once. Returns the pause before the next attempt, or null
// when the reset must fail.
export function resetRetryPause(stderr,attempt) {
 if(attempt>=5 || !String(stderr).includes('deadlock detected')) return null;
 return 200*attempt;
}
export function resetFirstRun(baseURL,seed=false) {
 assertLocalTarget(baseURL);
 const sql=`do $$ declare tables text; begin
  select string_agg(format('%I.%I',schemaname,tablename),',') into tables from pg_tables where schemaname='public';
  execute 'truncate '||tables||' restart identity cascade';
 end $$;
 truncate auth.users cascade;
 insert into public.setup_claim(closed) values(false);
 insert into public.company_engines(address,key_encrypted) values (${quote(engineAddress())},${quote(localEngineCipher)});
 ${seed?readFileSync(join(root,'supabase/seed.sql'),'utf8'):''}
 `;
 // As the local stack's superuser: the truncate cascades into each Add-on's own tables, which their own roles own and
 // postgres may not touch (#1367, ADR 0045 item 2).
 for(let attempt=1;;attempt++) {
  try {
   // Pin both connections to local sockets; --file=- makes psql wrap stdin in one transaction.
   psql('supabase_admin',['--single-transaction'],sql);
   return;
  } catch(error) {
   const pause=resetRetryPause(error?.stderr,attempt);
   if(pause===null) throw error;
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,pause);
  }
 }
}
