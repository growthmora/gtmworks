import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { libraryScreen } from '@/app/c/[slug]/[[...section]]/library-read';
import { askedOf } from '@/app/c/[slug]/[[...section]]/section-read';

// The Library's read (#5787), asked with the values of the page's address: `slug`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>libraryScreen({slug:givenOnce(asked,'slug')??'',asked:askedOf(asked)}));
