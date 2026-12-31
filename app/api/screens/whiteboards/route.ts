import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { whiteboardsScreen } from '@/app/c/[slug]/work/whiteboards/screen-read';

// The list of whiteboards' read (#5789), asked with the value of the page's address: `slug`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>whiteboardsScreen({slug:givenOnce(asked,'slug')??''}));
