import type { NextRequest } from 'next/server';
import { inLines, screenAnswer } from '@/lib/screen-answer';
import { givenOnce, pageParams } from '@/lib/screen-read';
import { conversationScreen } from '@/app/c/[slug]/conversations/[id]/screen-read';

// A Conversation's read (#5784), asked with the values of the page's address: `slug`, `id`, and what follows them. Asked in
// lines, as for a page being opened, its newest messages come with it, on a line of their own (#5791); answered as one, the browser reads
// them itself (GET /api/conversations), so that answer never waits on the Engine for them.
export const GET=(request:NextRequest)=>{ const asked=request.nextUrl.searchParams; return screenAnswer(()=>conversationScreen({slug:givenOnce(asked,'slug')??'',id:givenOnce(asked,'id')??'',asked:pageParams(asked)},{withMessages:inLines(request)}),request); };
