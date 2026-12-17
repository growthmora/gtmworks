import { cache } from 'react';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { supabaseConfig } from './supabase-config';

// One client per request (#771): React's cache keeps it for one server render, so a page and the helpers it calls share
// it; a route handler makes one per call, as before.
export const supabase=cache(async function supabase() {
  const jar = await cookies();
  return createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    cookieOptions: supabaseConfig.cookieOptions,
    cookies: { getAll: () => jar.getAll(), setAll: (items) => { try { items.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch { /* Server components cannot write cookies. */ } } }
  });
});
// The signed-in person, read once per request (#771): every part of one page asks this, not the auth server again.
export const signedInUser=cache(async()=>(await supabase()).auth.getUser());
// A person's own row as the page shows it (#3672): their language and theme (lib/i18n-server) and their name and photo
// (lib/company-reader), in one read per request rather than one for each, as the session's reader (row-level security).
export const personRow=cache(async(id:string)=>(await supabase()).from('people').select('language,theme,name,photo').eq('id',id).single()
 .then(result=>result as {data:{language:string|null,theme:string|null,name:string,photo:string|null}|null,error:unknown}));
