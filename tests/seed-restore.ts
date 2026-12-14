import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';

// The one synchronous database call a browser spec's tree may hold (#2659): the seed's restore, which runs before a
// file's first test and must finish before anything starts. Every other read or write of the lane's database is async
// (tests/fresh-seed.ts), because the fake Engine answers from the worker's own process and a blocking call leaves it
// silent for the call's length. Only tests/fresh-seed.ts imports this; no spec does.
const psqlAs = ['-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
export const restoreSeed = (sql: string) => execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', ...psqlAs, '-q', '--single-transaction'],
  { input: sql, stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8' });
