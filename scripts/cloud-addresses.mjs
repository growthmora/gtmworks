// The two addresses `npm run cloud:up` prints (scripts/cloud-up.sh): the local stack's database and the inbox its sign-in
// and invite emails land in (#1651). tests/lane.mjs reads their ports from supabase/config.toml, where they are written.
import { mail, portOf } from '../tests/lane.mjs';
process.stdout.write(`postgresql://postgres:postgres@127.0.0.1:${portOf('db')}/postgres\n${mail}\n`);
