import { companyReader, removedHref } from './company-reader';
import type { ScreenEnds } from './screen-read';

type Reader=NonNullable<Awaited<ReturnType<typeof companyReader>>>;
type OfCompany=Reader&{company:NonNullable<Reader['company']>};

/** Who reads a Company's screen, or where its page ends before anything of the Company is read (#5790): signed out, at the
 * sign-in page with the way `back`; removed from it, where they are told so; no Member of it, "not found". */
export async function screenReader(slug:string,back:string):Promise<{reader:OfCompany,ends?:undefined}|{reader?:undefined,ends:ScreenEnds}> {
 const reader=await companyReader(slug);
 if(!reader) return {ends:{kind:'go',to:`/sign-in?next=${encodeURIComponent(back)}`}};
 if(reader.removed) return {ends:{kind:'go',to:removedHref(reader.removed)}};
 const {company}=reader;
 return company?{reader:{...reader,company}}:{ends:{kind:'missing'}};
}
