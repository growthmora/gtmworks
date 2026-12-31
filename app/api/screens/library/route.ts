import type { NextRequest } from 'next/server';
import { givenOnce, screenAnswer } from '@/lib/screen-read';
import { libraryScreen } from '@/app/c/[slug]/[[...section]]/screen-read';

// The Library's read (#5787), asked with the page's address: `slug`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>libraryScreen({slug:givenOnce(asked,'slug')??''}));
