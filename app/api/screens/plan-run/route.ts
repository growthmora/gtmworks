import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { planRunScreen } from '@/app/c/[slug]/plan/runs/[mention]/screen-read';

// The read of the Run behind an Agent's comment (#5789), asked with the values of the page's address: `slug` and `mention`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>planRunScreen({slug:givenOnce(asked,'slug')??'',mention:givenOnce(asked,'mention')??''}));
