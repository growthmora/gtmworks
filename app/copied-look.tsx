'use client';
import { useEffect } from 'react';
import { copyWords } from '@/addons/plan-board/public/copied-words.mjs';
import { pasteWords } from '@/addons/plan-board/public/pasted-words.mjs';

// Words selected on any page and copied go out as what they are, not in the dark theme's look (#5307), and words pasted
// into a box that says how it keeps them, in `data-pasted`, keep their headings, lists, tables and links (#5311). The Plan
// board's page, a document of its own, answers its own (page/shortcuts.js).
export function CopiedLook() {
 useEffect(()=>{
  document.addEventListener('copy',copyWords); document.addEventListener('paste',pasteWords);
  return ()=>{ document.removeEventListener('copy',copyWords); document.removeEventListener('paste',pasteWords); };
 },[]);
 return null;
}
