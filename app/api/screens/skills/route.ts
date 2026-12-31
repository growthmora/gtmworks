import type { NextRequest } from 'next/server';
import { givenOnce, screenAnswer } from '@/lib/screen-read';
import { skillsScreen } from '@/app/c/[slug]/[[...section]]/screen-read';

// Skills' read (#5787), asked with the values of the page's address: `slug`, and `add` for Add a skill.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>skillsScreen({slug:givenOnce(asked,'slug')??'',add:asked.has('add')}));
