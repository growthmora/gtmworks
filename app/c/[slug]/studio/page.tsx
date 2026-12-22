import '@/app/studio/ui.css';
import '@/app/studio/studio.css';
import '@/app/studio/editor.css';
import { notFound, redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { sidebarReads } from '@/app/shell';
import Page from '@/app/page-frame';
import { StudioTabs, type StudioView } from '@/app/studio/tabs';
import { StudioPage } from '@/app/studio/studio';
import { cleanKit } from '@/lib/studio/brand.mjs';
import { w } from '@/app/studio/words';
import type { Post } from '@/lib/studio/posts.mjs';

// The Studio (lab): every post of the Company in one place, as a month, as the grid people will see, and by where each
// one stands. The posts are drawn with the page and kept fresh by the browser (app/studio/store.ts).
export default async function StudioRoute({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{view?:string}>}) {
 const [{slug},{view}]=await Promise.all([params,searchParams]); const [db,reader]=await Promise.all([supabase(),companyReader(slug)]);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/studio`)}`);
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!reader.company) notFound();
 const {company,user,role}=reader;
 const [brand,posts,[[agents]],publishes]=await Promise.all([db.rpc('brand_read',{c:company.id}),db.rpc('posts_read',{c:company.id}),sidebarReads(company.id),db.rpc('can_publish_posts',{c:company.id})]);
 const at:StudioView=view==='feed'||view==='pipeline'?view:'calendar';
 return <Page title={w('studio')} tabs={<StudioTabs slug={slug} at={at}/>}>
  <StudioPage view={at} now={new Date().toISOString()} first={posts.error?null:posts.data as {stamp:string,posts:Post[]|null}}
   studio={{company:company.id,slug,name:company.name,handle:slug.replaceAll('-',''),kit:cleanKit((brand.data as {kit?:unknown}|null)?.kit),branded:((brand.data as {version?:number}|null)?.version??0)>0,me:user.id,role,manage:reader.manage,canWrite:reader.canWrite,canPublish:publishes.data===true,
    people:reader.faces.map(({id,name})=>({id,name})),agents:agents.map(({id,name,is_default})=>({id,name,main:!!is_default}))}}/>
 </Page>;
}
