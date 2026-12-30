import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The Add-on's migrations (#1367, #1701): each of ./migrations applied once, in name order, when the container starts.
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
const here=dirname(fileURLToPath(import.meta.url));
const migrationsAt=join(here,'..','migrations');

/** @param {StoreFrame} frame */
export const migrationsStore=({pool})=>({
  /** Applies every migration the database does not hold yet, one Add-on at a time. `beside`: while another version serves
   * beside this one (../timers.mjs, #4495), so nobody may wait on it for longer than a moment: the database ends one that
   * waits for a lock, or holds its own, for too long, and the container does not start. @param {{beside?:boolean}} [when] */
  async migrate({beside=false}={}) {
   const client=await pool.connect();
   try {
    await client.query('begin');
    await client.query("select pg_advisory_xact_lock(hashtextextended('plan_board migrations',0))");
    await client.query('create table if not exists plan_board.migrations (name text primary key, applied_at timestamptz not null default now())');
    const {rows}=await client.query('select name from plan_board.migrations');
    const held=new Set(rows.map(row=>row.name));
    if(beside) await client.query("set local lock_timeout='800ms'; set local transaction_timeout='1800ms'");
    for(const name of readdirSync(migrationsAt).filter(file=>file.endsWith('.sql')).sort()) {
     if(held.has(name)) continue;
     await client.query(readFileSync(join(migrationsAt,name),'utf8'));
     await client.query('insert into plan_board.migrations(name) values($1)',[name]);
    }
    await client.query('commit');
   } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
   finally { client.release(); }
  },
});
