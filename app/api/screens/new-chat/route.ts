import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce, pageParams } from '@/lib/screen-read';
import { newChatScreen } from '@/app/c/[slug]/chat/[[...agent]]/screen-read';

// A new chat's read (#5784), asked with the values of the page's address: `slug`, `agent` when it names one, and what follows them.
export const GET=(request:NextRequest)=>{ const asked=request.nextUrl.searchParams; return screenAnswer(()=>newChatScreen({slug:givenOnce(asked,'slug')??'',agent:asked.has('agent')?asked.getAll('agent'):undefined,asked:pageParams(asked)}),request); };
