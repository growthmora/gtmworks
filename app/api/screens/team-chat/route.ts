import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce, wholeRead } from '@/lib/screen-read';
import { teamChatScreen } from '@/app/c/[slug]/team/[agent]/screen-read';

// An Agent's Team chat's read (#5785), asked with the values of the page's address: `slug` and `agent`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(async()=>wholeRead(await teamChatScreen({slug:givenOnce(asked,'slug')??'',agent:givenOnce(asked,'agent')??''})));
