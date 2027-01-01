import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { logScreen } from '@/app/c/[slug]/log/screen-read';

// The Activity log's read (#5790), asked with the values of the page's address: `slug`, and each filter it has.
export const GET=(request:NextRequest)=>{ const asked=request.nextUrl.searchParams; return screenAnswer(()=>logScreen({slug:givenOnce(asked,'slug')??'',
 asked:Object.fromEntries([...new Set(asked.keys())].flatMap(name=>name==='slug'?[]:[[name,givenOnce(asked,name)]]))}),request); };
