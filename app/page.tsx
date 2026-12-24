import { redirect } from 'next/navigation';
import { setupIsOpen } from '@/lib/first-run';
import { supabase } from '@/lib/supabase';
import { mustRead } from '@/lib/read-failed';
// Signed in, a person lands on the first Company they are a Member of; a Guest of a Company and nothing more (#1371)
// lands on its Plan board, the one part of gtmworks they reach. A read that failed is the error page with Try again, never
// "No company yet" (lib/read-failed.ts, #777).
export default async function Index() {
 const db=await supabase();
 const {data:{user}}=await db.auth.getUser();
 if(!user) redirect(await setupIsOpen()?'/first-run':'/sign-in');
 const companies=mustRead(await db.from('companies').select('slug').order('name').limit(1),'companies');
 if(companies?.length) redirect(`/c/${companies[0].slug}/chats`);
 const guestOf=mustRead(await db.rpc('guest_companies'),'the Companies of a Guest');
 const first=Array.isArray(guestOf)?guestOf[0]:null;
 redirect(first?.slug?`/c/${first.slug}/plan`:'/no-company');
}
