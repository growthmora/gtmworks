import type { ScreenRead } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import { sectionBack, type Asked } from './section-read';

/** All that the Library is drawn from: its files are the Engine's, read by the browser (./library.tsx). */
export async function libraryScreen({slug,asked}:{slug:string,asked:Asked}):Promise<ScreenRead<{company:string}>> {
 const {reader,ends}=await screenReader(slug,sectionBack(slug,'library',asked));
 return ends??{kind:'screen',person:reader.user.id,data:{company:reader.company.id}};
}
