import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { LibraryRow } from '@/app/c/[slug]/[[...section]]/library';
import { LanguageProvider } from '@/lib/i18n-client';
import type { LibraryFile } from '@/lib/library-files.mjs';

vi.mock('@/lib/link', () => ({ default: (props: { children?: unknown }) => <a {...props as object}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/library' }));

// #3189: a file of an archived Task carries a small Archived mark, in both languages, beside its Task. A live Task's file
// carries none.
const file=(over:Partial<LibraryFile>={}):LibraryFile=>({key:'s0',name:'weekly-report.md',kind:'report',image:false,at:'2026-12-10T12:00:00.000Z',
 agent:{id:'a1',name:'Lead'},origin:{type:'task',id:'t_1',name:'Weekly report'},waiting:false,archived:true,...over});

const row=(file:LibraryFile,language:'en'|'ar')=>render(<LanguageProvider language={language}>
 <ul className="lib-list"><LibraryRow file={file} language={language} onOpen={()=>{}}/></ul>
</LanguageProvider>);

test('a file of an archived Task is marked Archived in English and Arabic, and a live Task\'s is not', async () => {
 for(const [language,word] of [['en','Archived'],['ar','مؤرشفة']] as const) {
  const screen=await row(file(),language);
  await expect.element(screen.getByText(word,{exact:true})).toBeVisible();
  await screen.unmount();
 }
 const live=await row(file({archived:false}),'en');
 expect(live.container.querySelector('.lib-archived')).toBeNull();
});
