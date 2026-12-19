'use client';
import { useLayoutEffect } from 'react';

// The person's Reduce motion (#3704) on the Company's pages: their own row is the truth (public.people.reduce_motion), and
// this sets `<html data-reduce-motion>` from it and mirrors it in the `gw-reduce-motion` cookie, which the root layout reads so
// the next page is drawn calm from its first paint (as the density is, app/layout.tsx). A person on a second device gets it from
// their row at the first Company page.
const reduceMotionCookie='gw-reduce-motion';
/** Sets, on this browser, whether motion is reduced: the attribute, and the cookie the next page is drawn from. @param {boolean} on */
export function applyReduceMotion(on:boolean) {
 if(on) document.documentElement.setAttribute('data-reduce-motion','on'); else document.documentElement.removeAttribute('data-reduce-motion');
 document.cookie=`${reduceMotionCookie}=${on?'on':'off'}; path=/; max-age=31536000; samesite=lax`;
}
export function ReduceMotionMark({on}:{on:boolean}) {
 useLayoutEffect(()=>{ applyReduceMotion(on); },[on]);
 return null;
}
