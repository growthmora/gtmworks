import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { planScreen } from '@/app/c/[slug]/plan/[[...path]]/screen-read';

// The Plan board's place's read (#5789), asked with the values of the page's address: `slug`, `path`, what follows /plan/ in
// it (b/<board>), and `query`, its own query as one value, which is the page inside's.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>planScreen({slug:givenOnce(asked,'slug')??'',path:(givenOnce(asked,'path')??'').split('/').filter(Boolean),query:new URLSearchParams(givenOnce(asked,'query')).toString()}));
