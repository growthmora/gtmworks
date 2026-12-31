import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { settingsAsked, settingsSection } from '@/app/c/[slug]/settings/screen-read';

// What one section of Settings is drawn from (#5786), and no other's: the one the page's address opens, asked with that
// address's values: `slug`, `section`, and `part` for a page of the Company knowledge.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>settingsSection(settingsAsked(givenOnce(asked,'slug')??'',asked)));
