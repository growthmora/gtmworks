import { notFound } from 'next/navigation';
import { getI18n } from '@/lib/i18n-server';
import { sections } from '@/lib/navigation';
import { companyReader } from '@/lib/company-reader';
import Page from '@/app/page-frame';

// The page slot's default (the `children` slot beside `@settings`), drawn only when Next cannot tell what the page slot
// last drew; it is then the Company's frame, out of reach under the overlay the `settings` slot draws over it. At Settings'
// own address the page slot is not this default but app/c/[slug]/[[...section]] at section `settings`, which draws the
// frame with `data-settings-frame` (#3035); Next still needs this file to build that address, which answers "not found"
// without it (#3121, measured). Signed out, it draws nothing; the slot sends the person to sign in.
export default async function SettingsFrame({params}:{params:Promise<{slug:string}>}) {
 const {t}=await getI18n(); const {slug}=await params;
 const reader=await companyReader(slug);
 if(!reader) return null;
 if(!reader.company) notFound();
 return <div className="contents" inert><Page title={t(sections.settings)}><main className="content"/></Page></div>;
}
