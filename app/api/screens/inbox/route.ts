import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { inboxScreen } from '@/app/c/[slug]/[[...section]]/inbox-read';
import { askedOf } from '@/app/c/[slug]/[[...section]]/section-read';

// The Inbox's read (#5790), asked with the values of the page's address: `slug`, and `view` when it has one.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>inboxScreen({slug:givenOnce(asked,'slug')??'',view:givenOnce(asked,'view'),asked:askedOf(asked)}));
