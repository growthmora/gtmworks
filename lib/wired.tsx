'use client';
import { useEffect } from 'react';

// A page says when its controls are wired (#3226). The server draws every control at once, and its handlers come only
// with the page's scripts: a click, a press or typing before then is lost, by a person and by a test alike (#1418, #2720,
// #3091). So the server writes `data-wired="false"` on the page's root element, and this component, the root layout's
// last, writes `true` once the layout's first draw has committed: its effect runs after every effect of that draw, so the
// controls that draw holds have their handlers. A part that streams in later hydrates after it, and React's own mark on
// each of its controls says when (tests/wired.ts reads it). The Plan board's pages say the same with their last module
// (addons/plan-board/public/page/wired.js). The browser tests wait for both before every act; nothing in the page reads it.
export function Wired() {
  useEffect(() => { document.documentElement.setAttribute('data-wired', 'true'); }, []);
  return null;
}
