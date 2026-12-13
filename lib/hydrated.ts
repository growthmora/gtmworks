'use client';
import { useSyncExternalStore } from 'react';

// Whether the page has hydrated (#2992, was #2935): false on the server and while React hydrates what the server drew,
// so the browser's first draw matches the server's HTML; true once hydrated, and from the first draw for a part first
// drawn in the browser (a client navigation). A form drawn on the server stays read-only or disabled until then, since a
// press or a keystroke before its handlers arrive is lost or sent by the browser itself.
//
// The subscribe of a store whose value never changes once read: one that only the browser knows (the reader's time zone,
// whether it is a Mac) uses it with its own snapshots, the server's snapshot drawn until hydrated.
export const noChange=()=>()=>{};
const inBrowser=()=>true, onServer=()=>false;
export const useHydrated=()=>useSyncExternalStore(noChange,inBrowser,onServer);
