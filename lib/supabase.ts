import { cache } from 'react';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { supabaseConfig } from './supabase-config';
import { tokenClaims } from './session-token.mjs';

// One client per request (#771): React's cache keeps it for one server render, so a page and the helpers it calls share
// it; a route handler makes one per call, as before.
export const supabase=cache(async function supabase() {
  const jar = await cookies();
  return createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    cookieOptions: supabaseConfig.cookieOptions,
    cookies: { getAll: () => jar.getAll(), setAll: (items) => { try { items.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch { /* Server components cannot write cookies. */ } } }
  });
});
// The signed-in person, read once per request (#771): every part of one page asks this. Checked by the database rather
// than the auth server (#3672, ADR 0069): the session's token, refreshed by the proxy when it had run out, is read for
// who it names (lib/session-token), and public.session_is_live is asked with it, which the database's API answers only
// for a token signed with the install's secret and not expired, and which says whether its session is still there and
// its person not shut out, as the auth server's own check did. One read, beside the page's first reads, where the
// auth server's answer was a round of its own; nothing about the person is drawn until it says yes, and a no or a
// failure is signed out.
export const signedInUser=cache(async():Promise<{data:{user:{id:string,email?:string}|null}}>=>{
  const db=await supabase();
  const {data:{session}}=await db.auth.getSession();
  const claims=tokenClaims(session?.access_token);
  if(!claims) return {data:{user:null}};
  const {data:live,error}=await db.rpc('session_is_live');
  return {data:{user:!error&&live===true?{id:claims.sub,...(claims.email?{email:claims.email}:{})}:null}};
});
// A person's own row as the page shows it (#3672): their language and theme (lib/i18n-server) and their name and photo
// (lib/company-reader), in one read per request rather than one for each, as the session's reader (row-level security).
export const personRow=cache(async(id:string)=>(await supabase()).from('people').select('language,theme,name,photo').eq('id',id).single()
 .then(result=>result as {data:{language:string|null,theme:string|null,name:string,photo:string|null}|null,error:unknown}));
