import { LOCAL_ANON_KEY } from './settings.mjs';

// The local stack's API address from the checkout's supabase/config.toml (#1651): the stack's ports are written there
// and nowhere else. A release image carries no config, and an install always sets NEXT_PUBLIC_SUPABASE_URL
// (lib/settings.mjs, docker-compose.install.yml), so without it the address is empty. The Edge runtime (middleware
// loads this module through lib/supabase-config) has no builtin modules and throws on the request for one, and there
// the variable is always set.
function localUrl() {
 if (process.env.NEXT_RUNTIME === 'edge') return '';
 const readFileSync = globalThis.process?.getBuiltinModule?.('node:fs')?.readFileSync;
 if (!readFileSync) return '';
 let section = '';
 try {
  for (const line of readFileSync('supabase/config.toml', 'utf8').split('\n')) {
   section = line.match(/^\[([^\]]+)\]$/)?.[1] ?? section;
   const port = /^port = (\d+)$/.exec(line)?.[1];
   if (section === 'api' && port) return `http://127.0.0.1:${port}`;
  }
 } catch { /* no supabase/config.toml here: a release install */ }
 return '';
}

export function supabaseSettings(env = process.env) {
 return {
  url: env.NEXT_PUBLIC_SUPABASE_URL || localUrl(),
  anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY || LOCAL_ANON_KEY,
  ...(env.GTMWORKS_SELF_HOSTED === 'true' ? {cookieOptions:{name:'sb-gtmworks-auth-token'}} : {}),
 };
}
