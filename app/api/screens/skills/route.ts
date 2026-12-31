import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { skillsScreen } from '@/app/c/[slug]/[[...section]]/skills-read';
import { askedOf } from '@/app/c/[slug]/[[...section]]/section-read';

// Skills' read (#5787), asked with the values of the page's address: `slug`, and `add` for Add a skill.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>skillsScreen({slug:givenOnce(asked,'slug')??'',add:asked.has('add'),asked:askedOf(asked)}));
