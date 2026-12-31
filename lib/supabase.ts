import { cache } from 'react';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { supabaseConfig } from './supabase-config';
import { tokenClaims } from './session-token.mjs';
import { oneClient } from './one-request.mjs';
import { once } from './shared-reads.mjs';
import { mustRead } from './read-failed';

// One client per request (#771): React's cache keeps it for one server render, so a page and the helpers it calls share
// it; a route handler makes one per call, as before, but for the reads answered in one request (app/api/reads, #4510), which
// share it and what the auth server says of its session.
export const supabase=cache(()=>oneClient(async()=>{
  const jar = await cookies();
  const client = createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    cookieOptions: supabaseConfig.cookieOptions,
    cookies: { getAll: () => jar.getAll(), setAll: (items) => { try { items.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch { /* Server components cannot write cookies. */ } } }
  });
  const asked = client.auth.getUser.bind(client.auth);
  client.auth.getUser = token => token ? asked(token) : once(client, 'signedIn', () => asked());
  return client;
}));
// The signed-in person, read once per request (#771): every part of one page asks this. Checked by the database rather
// than the auth server (#3672, ADR 0069): the session's token, refreshed by the proxy when it had run out, is read for
// who it names (lib/session-token), and public.session_person is asked with it, which the database's API answers only
// for a token signed with the install's secret and not expired, and which says whose session it is while the session is
// still there and its person not shut out, as the auth server's own check did. The person is the database's answer, never
// the token's unchecked claims: the client sends whichever token its session holds when the call goes out, so an answer
// for another person than the one read is no one. One read, beside the page's first reads, where the auth server's
// answer was a round of its own; nothing about the person is drawn until it answers. No one or a refusal is signed out;
// a database that did not answer (no answer, a timeout, 5xx) is a read that failed, so the page says it could not be
// read and a person signed in is never shown the sign-in form for it (lib/read-failed).
export async function signedInUserWith(db: Awaited<ReturnType<typeof supabase>>):Promise<{data:{user:{id:string,email?:string}|null}}>{
  const {data:{session}}=await db.auth.getSession();
  const claims=tokenClaims(session?.access_token);
  if(!claims) return {data:{user:null}};
  const {data,error,status}=await db.rpc('session_person');
  if(error&&(!status||status===408||status===429||status>=500)) mustRead({data,error},'session');
  const person=!error&&data&&typeof data==='object'?data as {id?:unknown,email?:unknown}:null;
  if(!person||person.id!==claims.sub) return {data:{user:null}};
  return {data:{user:{id:claims.sub,...(typeof person.email==='string'&&person.email?{email:person.email}:{})}}};
}
// Asked once too for a request answered as one (lib/one-request.mjs), where React's cache keeps nothing: a screen's read by
// its route (#5781). The same for the person's row below.
export const signedInUser=cache(async()=>{ const db=await supabase(); return once(db,'signedInUser',()=>signedInUserWith(db)); });
// A person's own row as the page shows it (#3672): their name and photo, and since #3704 their Reduce motion and Show suggested
// actions choices (lib/company-reader), read once per request, as
// the session's reader (row-level security).
export const personRow=cache(async(id:string)=>{
 const db=await supabase();
 return once(db,`person:${id}`,async()=>await db.from('people').select('name,photo,reduce_motion,show_suggestions').eq('id',id).single() as {data:{name:string,photo:string|null,reduce_motion:boolean,show_suggestions:boolean}|null,error:unknown});
});
