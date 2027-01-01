import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { numbersScreen } from '@/app/c/[slug]/numbers/screen-read';

// Numbers' read (#5790), asked with the values of the page's address: `slug`, and `period` when it has one.
export const GET=(request:NextRequest)=>{ const asked=request.nextUrl.searchParams; return screenAnswer(()=>numbersScreen({slug:givenOnce(asked,'slug')??'',period:givenOnce(asked,'period')}),request); };
