import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce, landedRead, pageParams } from '@/lib/screen-read';
import { conversationScreen } from '@/app/c/[slug]/conversations/[id]/screen-read';

// A Conversation's read (#5784), asked with the values of the page's address: `slug`, `id`, and what follows them. The browser reads
// its messages itself (GET /api/conversations), so the answer never waits on the Engine for them.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(async()=>landedRead(await conversationScreen({slug:givenOnce(asked,'slug')??'',id:givenOnce(asked,'id')??'',asked:pageParams(asked)})));
