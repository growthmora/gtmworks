import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { homeScreen } from '@/app/c/[slug]/[[...section]]/home-read';
import { askedOf } from '@/app/c/[slug]/[[...section]]/section-read';

// Home's read (#5790), asked with the values of the page's address: `slug`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>homeScreen({slug:givenOnce(asked,'slug')??'',asked:askedOf(asked)}));
