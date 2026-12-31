import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { frameScreen } from '@/app/c/[slug]/frame-read';

// The frame's read (#5783), asked with the Company's address, `slug`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>frameScreen({slug:givenOnce(asked,'slug')??''}));
