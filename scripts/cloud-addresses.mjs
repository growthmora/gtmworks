// The two addresses `npm run cloud:up` prints (scripts/cloud-up.sh): the local stack's database and the inbox its sign-in
// and invite emails land in (#1651). cloud:up always runs lane 0, and tests/lane.mjs reads the ports from
// supabase/config.toml, where they are written.
import { mailOf, portOf } from '../tests/lane.mjs';
process.stdout.write(`postgresql://postgres:postgres@127.0.0.1:${portOf('db', 0)}/postgres\n${mailOf(0)}\n`);
