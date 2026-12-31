import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { whiteboardScreen } from '@/app/c/[slug]/work/whiteboards/[board]/screen-read';

// One whiteboard's read (#5789), asked with the values of the page's address: `slug` and `board`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>whiteboardScreen({slug:givenOnce(asked,'slug')??'',board:givenOnce(asked,'board')??''}));
