import type { ReactNode } from 'react';
// The channels' marks, drawn small in one line weight so a row of them reads as one set (lab).
const marks:Record<string,ReactNode>={
 instagram:<><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.6"/><path d="M16.4 7.6h.01" strokeWidth="2.4"/></>,
 facebook:<path d="M13.5 20.5v-8h2.9l.5-3.3h-3.4V7.4c0-1 .5-1.7 1.8-1.7H17V3.3c-.5 0-1.2-.1-2-.1-2.6 0-4.3 1.5-4.3 4.1v1.9H7.8v3.3h2.9v8z" fill="currentColor" stroke="none"/>,
 tiktok:<path d="M15.6 3.5c.3 2.3 1.7 3.8 4 4v3c-1.5 0-2.9-.4-4-1.2v5.8a5.6 5.6 0 1 1-6.6-5.5v3.2a2.5 2.5 0 1 0 3.5 2.3V3.5z" fill="currentColor" stroke="none"/>,
 linkedin:<path d="M4.4 9h3.3v10.6H4.4zM6 3.9a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8zM9.8 9H13v1.5c.5-.9 1.6-1.8 3.3-1.8 3.4 0 4 2.2 4 5.1v5.8H17v-5.2c0-1.2 0-2.8-1.7-2.8s-2 1.3-2 2.7v5.3H9.8z" fill="currentColor" stroke="none"/>,
 x:<path d="M4 4.2h4.7l3.6 5 4.3-5h2.1l-5.4 6.4 6.3 9.2h-4.7l-4-5.7-4.9 5.7H3.9l6-7z" fill="currentColor" stroke="none"/>,
 email:<><rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/></>,
 blog:<><rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 8.5h8M8 12h8M8 15.5h4.5"/></>,
};
export const ChannelIcon=({channel}:{channel:string})=><svg className="gw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{marks[channel]}</svg>;
