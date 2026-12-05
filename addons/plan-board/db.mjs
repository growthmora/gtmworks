import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// The Plan board's data (#1367, ADR 0045 item 2): a schema of its own in gtmworks's database, `plan_board`, reached by the
// Add-on's own role, which reaches nothing of gtmworks's but the Companies its rows belong to. So a backup of the install
// holds the boards and a restore puts them back. Its tables are made by its own migrations (./migrations), each applied
// once, in name order, when the container starts; every table they make is on supabase/register.json under the Add-on.
const here=dirname(fileURLToPath(import.meta.url));
const migrationsAt=join(here,'migrations');

/** @typedef {{id:string,name:string,madeAt:string}} Board */

/** @param {string} url the Add-on role's connection (PLAN_BOARD_DATABASE_URL) */
export function boardStore(url) {
 const pool=new pg.Pool({connectionString:url,max:5});
 pool.on('error',()=>{});
 return {
  /** Applies every migration the database does not hold yet, one Add-on at a time. */
  async migrate() {
   const client=await pool.connect();
   try {
    await client.query('begin');
    await client.query("select pg_advisory_xact_lock(hashtextextended('plan_board migrations',0))");
    await client.query('create table if not exists plan_board.migrations (name text primary key, applied_at timestamptz not null default now())');
    const {rows}=await client.query('select name from plan_board.migrations');
    const held=new Set(rows.map(row=>row.name));
    for(const name of readdirSync(migrationsAt).filter(file=>file.endsWith('.sql')).sort()) {
     if(held.has(name)) continue;
     await client.query(readFileSync(join(migrationsAt,name),'utf8'));
     await client.query('insert into plan_board.migrations(name) values($1)',[name]);
    }
    await client.query('commit');
   } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
   finally { client.release(); }
  },
  /** A Company's boards, oldest first. @param {string} company @returns {Promise<Board[]>} */
  async boards(company) {
   const {rows}=await pool.query('select id,name,made_at from plan_board.boards where company_id=$1 order by made_at,id',[company]);
   return rows.map(row=>({id:row.id,name:row.name,madeAt:row.made_at.toISOString()}));
  },
  /** One board of a Company, or null. @param {string} company @param {string} id @returns {Promise<Board|null>} */
  async board(company,id) {
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
   const {rows:[row]}=await pool.query('select id,name,made_at from plan_board.boards where company_id=$1 and id=$2',[company,id]);
   return row?{id:row.id,name:row.name,madeAt:row.made_at.toISOString()}:null;
  },
  /** A new board of a Company, made by a person. @param {string} company @param {string} person @param {string} name @returns {Promise<Board>} */
  async make(company,person,name) {
   const {rows:[row]}=await pool.query('insert into plan_board.boards(company_id,name,made_by) values($1,$2,$3) returning id,name,made_at',[company,name,person]);
   return {id:row.id,name:row.name,madeAt:row.made_at.toISOString()};
  },
  /**
   * Deletes each Company's boards an Administrator asked to delete (#1367, public.addon_erasures): the boards made before
   * the request, so a board made after the Add-on was installed again stays, and marks it erased with how many went.
   * gtmworks only records the request; this role, which owns the boards, deletes them. @returns {Promise<number>} requests done
   */
  async erase() {
   const client=await pool.connect();
   try {
    await client.query('begin');
    const {rows}=await client.query("select id from public.addon_erasures where addon='plan-board' and erased_at is null order by id for update skip locked");
    // A board whose insert began before the request may not have committed yet: the lock waits for every insert under
    // way, so the delete below sees it.
    if(rows.length) await client.query('lock table plan_board.boards in share mode');
    for(const row of rows) {
     // The cutoff stays in Postgres, to the microsecond: a JavaScript Date would round it to the millisecond.
     const gone=await client.query(`delete from plan_board.boards b using public.addon_erasures e
      where e.id=$1 and b.company_id=e.company_id and b.made_at<=e.requested_at`,[row.id]);
     await client.query('update public.addon_erasures set erased_at=now(),boards=$2 where id=$1',[row.id,gone.rowCount??0]);
    }
    await client.query('commit');
    return rows.length;
   } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
   finally { client.release(); }
  },
  end:()=>pool.end(),
 };
}
