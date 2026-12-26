'use client';
import { useEffect } from 'react';
import { copyWords } from '@/addons/plan-board/public/copied-words.mjs';

// Words selected on any page and copied go out as what they are, not in the dark theme's look (#5307). The Plan board's
// page, a document of its own, answers its own copies (page/shortcuts.js).
export function CopiedLook() {
 useEffect(()=>{ document.addEventListener('copy',copyWords); return ()=>document.removeEventListener('copy',copyWords); },[]);
 return null;
}
