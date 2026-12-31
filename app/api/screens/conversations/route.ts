import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { conversationsScreen } from '@/app/c/[slug]/conversations/screen-read';

// All conversations' read (#5781), asked with the values of the page's address: `slug`, and `tab` when it has one.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>conversationsScreen({slug:givenOnce(asked,'slug')??'',tab:givenOnce(asked,'tab')}));
