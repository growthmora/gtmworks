import '@/app/studio/ui.css';
import '@/app/studio/brand.css';
import { notFound, redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { mustRead } from '@/lib/read-failed';
import { companyReader, removedHref } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { StudioTabs } from '@/app/studio/tabs';
import { BrandPage } from '@/app/studio/brand-page';
import { cleanKit } from '@/lib/studio/brand.mjs';
import { w } from '@/app/studio/words';

// The Brand of a Company (lab): how it sounds, looks and plans, which every post, slide, plan and Agent works from.
export default async function BrandRoute({params}:{params:Promise<{slug:string}>}) {
 const {slug}=await params; const [db,reader]=await Promise.all([supabase(),companyReader(slug)]);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/studio/brand`)}`);
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!reader.company) notFound();
 const read=mustRead(await db.rpc('brand_read',{c:reader.company.id}),'brand') as {version:number,kit:unknown,by:string|null,at:string|null}|null;
 if(!read) notFound();
 return <Page title={w('brand')} tabs={<StudioTabs slug={slug} at="brand"/>}>
  <BrandPage company={reader.company.id} name={reader.company.name} manage={reader.manage} first={{...read,kit:cleanKit(read.kit)}}/>
 </Page>;
}
