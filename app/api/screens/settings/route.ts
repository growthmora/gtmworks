import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { settingsAsked, settingsFrame } from '@/app/c/[slug]/settings/screen-read';

// What Settings' frame is drawn from (#5786), asked with the values of the page's address: `slug`, and its `section` and the
// rest, which a signed-out reader is brought back to.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>settingsFrame(settingsAsked(givenOnce(asked,'slug')??'',asked)));
